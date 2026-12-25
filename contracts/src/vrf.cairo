use core::ec::stark_curve;
use core::ec::{EcPointTrait, EcStateTrait, NonZeroEcPoint};
use core::poseidon::poseidon_hash_span;
use starknet::ContractAddress;

pub const VRF_DOMAIN_INPUT: felt252 = 'LOOT_SHOWCASE_VRF_V1';
pub const VRF_DOMAIN_H2C: felt252 = 'LOOT_VRF_H2C_V1';
pub const VRF_DOMAIN_DLEQ: felt252 = 'LOOT_VRF_DLEQ_V1';
pub const VRF_DOMAIN_OUT: felt252 = 'LOOT_VRF_OUT_V1';
pub const VRF_DOMAIN_FALLBACK: felt252 = 'LOOT_VRF_FALLBACK_V1';
pub const VRF_DOMAIN_PACK_PAYLOAD: felt252 = 'LOOT_PACK_PAYLOAD_V1';
pub const VRF_DOMAIN_FORGE_PAYLOAD: felt252 = 'LOOT_FORGE_PAYLOAD_V1';

pub const VRF_KIND_PACK: felt252 = 'PACK';
pub const VRF_KIND_FORGE: felt252 = 'FORGE';

/// Permissionless block-hash fallback delay (blocks after commit_block).
/// 100 blocks (~5-10 min) eliminates short-window ECVRF-vs-fallback rerolling
/// while guaranteeing censorship resistance via `get_block_hash_syscall(commit_block + 1)`.
pub const VRF_FALLBACK_BLOCKS: u64 = 100;

/// Stark curve group order N.
pub const STARK_ORDER_U256: u256 =
    0x800000000000010ffffffffffffffffb781126dcae7b2321e66a241adc64d2f;

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct VrfProof {
    pub gamma_x: felt252,
    pub gamma_y: felt252,
    pub c: felt252,
    pub s: felt252,
}

pub fn assert_valid_vrf_public_key(pk_x: felt252, pk_y: felt252) -> NonZeroEcPoint {
    EcPointTrait::new_nz(pk_x, pk_y).expect('Invalid VRF public key')
}

pub fn pack_forge_recipe(b1: u16, b2: u16, b3: u16) -> u64 {
    b1.into() + b2.into() * 0x10000_u64 + b3.into() * 0x100000000_u64
}

pub fn unpack_forge_recipe(packed: u64) -> (u16, u16, u16) {
    let b1: u16 = (packed & 0xffff_u64).try_into().unwrap();
    let b2: u16 = ((packed / 0x10000_u64) & 0xffff_u64).try_into().unwrap();
    let b3: u16 = ((packed / 0x100000000_u64) & 0xffff_u64).try_into().unwrap();
    (b1, b2, b3)
}

pub fn compute_pack_payload_hash(
    pack_type: u8, count: u32, bias: u8, base_nonce: u32,
) -> felt252 {
    poseidon_hash_span(
        array![
            VRF_DOMAIN_PACK_PAYLOAD, pack_type.into(), count.into(), bias.into(), base_nonce.into(),
        ]
            .span(),
    )
}

pub fn compute_forge_payload_hash(base_nonce: u64, recipes: Span<(u16, u16, u16)>) -> felt252 {
    let mut elements: Array<felt252> = array![
        VRF_DOMAIN_FORGE_PAYLOAD, base_nonce.into(), recipes.len().into(),
    ];
    let mut i: usize = 0;
    while i < recipes.len() {
        let (b1, b2, b3) = *recipes.at(i);
        elements.append(pack_forge_recipe(b1, b2, b3).into());
        i += 1;
    }
    poseidon_hash_span(elements.span())
}

pub fn compute_vrf_input_hash(
    contract: ContractAddress,
    chain_id: felt252,
    player: ContractAddress,
    kind: felt252,
    commit_id: u64,
    commit_block: u64,
    payload_hash: felt252,
) -> felt252 {
    poseidon_hash_span(
        array![
            VRF_DOMAIN_INPUT,
            contract.into(),
            chain_id,
            player.into(),
            kind,
            commit_id.into(),
            commit_block.into(),
            payload_hash,
        ]
            .span(),
    )
}

/// Try-and-increment hash-to-curve on the Stark curve with canonical EVEN y-coordinate.
pub fn hash_to_curve(msg_hash: felt252) -> NonZeroEcPoint {
    let mut counter: u32 = 0;
    loop {
        assert(counter < 256, 'H2C failed');
        let x = poseidon_hash_span(array![VRF_DOMAIN_H2C, msg_hash, counter.into()].span());
        match EcPointTrait::new_nz_from_x(x) {
            Option::Some(pt) => {
                let (px, y) = pt.coordinates();
                let y_u256: u256 = y.into();
                if (y_u256.low & 1) == 1 {
                    break EcPointTrait::new_nz(px, -y).unwrap();
                } else {
                    break pt;
                }
            },
            Option::None => { counter += 1; },
        }
    }
}

pub fn compute_dleq_challenge(
    msg_hash: felt252,
    pk_x: felt252,
    pk_y: felt252,
    h_x: felt252,
    h_y: felt252,
    gamma_x: felt252,
    gamma_y: felt252,
    u_x: felt252,
    u_y: felt252,
    v_x: felt252,
    v_y: felt252,
) -> felt252 {
    let raw: u256 = poseidon_hash_span(
        array![
            VRF_DOMAIN_DLEQ, msg_hash, pk_x, pk_y, h_x, h_y, gamma_x, gamma_y, u_x, u_y, v_x, v_y,
        ]
            .span(),
    )
        .into();
    let reduced: u256 = raw % STARK_ORDER_U256;
    reduced.try_into().unwrap()
}

/// Verifies a Stark-curve Chaum-Pedersen DLEQ ECVRF proof (`Gamma = sk * H(msg_hash)`)
/// and returns the unique deterministic output `poseidon('LOOT_VRF_OUT_V1', Gamma.x, Gamma.y)`.
pub fn verify_ecvrf_proof(
    pk_x: felt252, pk_y: felt252, msg_hash: felt252, proof: VrfProof,
) -> felt252 {
    let _pk_pt = assert_valid_vrf_public_key(pk_x, pk_y);
    let _gamma_pt = EcPointTrait::new_nz(proof.gamma_x, proof.gamma_y).expect('Invalid VRF gamma');
    let neg_pk_pt = EcPointTrait::new_nz(pk_x, -pk_y).unwrap();
    let neg_gamma_pt = EcPointTrait::new_nz(proof.gamma_x, -proof.gamma_y).unwrap();

    let c_u: u256 = proof.c.into();
    assert(c_u >= 1 && c_u < STARK_ORDER_U256, 'Invalid VRF challenge');
    let s_u: u256 = proof.s.into();
    assert(s_u >= 1 && s_u < STARK_ORDER_U256, 'Invalid VRF response');

    let h_pt = hash_to_curve(msg_hash);
    let g_pt = EcPointTrait::new_nz(stark_curve::GEN_X, stark_curve::GEN_Y).unwrap();

    // U = s * G - c * PK
    let mut u_state = EcStateTrait::init();
    u_state.add_mul(proof.s, g_pt);
    u_state.add_mul(proof.c, neg_pk_pt);
    let u_pt = u_state.finalize_nz().expect('Invalid VRF proof');

    // V = s * H - c * Gamma
    let mut v_state = EcStateTrait::init();
    v_state.add_mul(proof.s, h_pt);
    v_state.add_mul(proof.c, neg_gamma_pt);
    let v_pt = v_state.finalize_nz().expect('Invalid VRF proof');

    let (h_x, h_y) = h_pt.coordinates();
    let (u_x, u_y) = u_pt.coordinates();
    let (v_x, v_y) = v_pt.coordinates();

    let expected_c = compute_dleq_challenge(
        msg_hash, pk_x, pk_y, h_x, h_y, proof.gamma_x, proof.gamma_y, u_x, u_y, v_x, v_y,
    );
    assert(expected_c != 0 && expected_c == proof.c, 'Invalid VRF proof');

    poseidon_hash_span(array![VRF_DOMAIN_OUT, proof.gamma_x, proof.gamma_y].span())
}

pub fn compute_fallback_entropy(block_hash: felt252, msg_hash: felt252) -> felt252 {
    poseidon_hash_span(array![VRF_DOMAIN_FALLBACK, block_hash, msg_hash].span())
}
