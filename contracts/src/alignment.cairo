use core::keccak::compute_keccak_byte_array;
use core::poseidon::poseidon_hash_span;
use starknet::ContractAddress;
use starknet::eth_address::EthAddress;
use starknet::eth_signature::verify_eth_signature;
use starknet::secp256_trait::Signature;

fn append_felt_hex_64(ref out: ByteArray, val: felt252) {
    let hex_chars: ByteArray = "0123456789abcdef";
    let mut v: u256 = val.into();
    let mut nibbles: Array<u8> = array![];
    let mut i: usize = 0;
    while i < 64 {
        let nib: u8 = (v % 16).try_into().unwrap();
        nibbles.append(nib);
        v /= 16;
        i += 1;
    }
    out.append(@"0x");
    let mut j: usize = 64;
    while j > 0 {
        j -= 1;
        let ch = hex_chars.at((*nibbles.at(j)).into()).unwrap();
        out.append_byte(ch);
    }
}

/// Computes the standard EIP-191 Ethereum Signed Message hash for binding `starknet_player`
/// (`"Loot Showcase Alignment:" + 0x-padded-64-hex(starknet_player)`).
pub fn compute_alignment_msg_hash(starknet_player: ContractAddress) -> u256 {
    let mut inner: ByteArray = "Loot Showcase Alignment:";
    append_felt_hex_64(ref inner, starknet_player.into());

    let mut payload: ByteArray = "";
    payload.append_byte(0x19);
    payload.append(@"Ethereum Signed Message:");
    payload.append_byte(0x0a);
    let len_str = format!("{}", inner.len());
    payload.append(@len_str);
    payload.append(@inner);

    // compute_keccak_byte_array returns little-endian u256; reverse words/bytes into big-endian for verify_eth_signature
    let le = compute_keccak_byte_array(@payload);
    let low_rev = core::integer::u128_byte_reverse(le.high);
    let high_rev = core::integer::u128_byte_reverse(le.low);
    u256 { low: low_rev, high: high_rev }
}

pub fn verify_evm_alignment_signature(
    evm_address: EthAddress,
    starknet_player: ContractAddress,
    sig_r: u256,
    sig_s: u256,
    y_parity: bool,
) {
    let msg_hash = compute_alignment_msg_hash(starknet_player);
    let signature = Signature { r: sig_r, s: sig_s, y_parity };
    verify_eth_signature(msg_hash, signature, evm_address);
}

pub fn pack_starter_packs(explorer: u32, adventurer: u32, degen: u32) -> felt252 {
    let two32: u256 = 0x100000000;
    let packed: u256 = explorer.into() + adventurer.into() * two32 + degen.into() * two32 * two32;
    packed.try_into().unwrap()
}

pub fn compute_eligibility_leaf(
    evm_address: EthAddress,
    mult_bps: u16,
    starter_ink: u64,
    starter_exp: u32,
    starter_adv: u32,
    starter_deg: u32,
) -> felt252 {
    let evm_felt: felt252 = evm_address.into();
    let packs_felt = pack_starter_packs(starter_exp, starter_adv, starter_deg);
    poseidon_hash_span(array![evm_felt, mult_bps.into(), starter_ink.into(), packs_felt].span())
}

/// Verifies a sorted-pair Poseidon Merkle proof against `root`.
pub fn verify_poseidon_merkle_proof(
    leaf: felt252, proof: Span<felt252>, root: felt252,
) -> bool {
    let mut current: felt252 = leaf;
    let mut i: usize = 0;
    while i < proof.len() {
        let sibling = *proof.at(i);
        let cur_u256: u256 = current.into();
        let sib_u256: u256 = sibling.into();
        if cur_u256 <= sib_u256 {
            current = poseidon_hash_span(array![current, sibling].span());
        } else {
            current = poseidon_hash_span(array![sibling, current].span());
        }
        i += 1;
    }
    current == root
}
