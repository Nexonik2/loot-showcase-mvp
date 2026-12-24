use core::keccak::cairo_keccak;
use core::poseidon::poseidon_hash_span;
use core::traits::DivRem;
use starknet::ContractAddress;
use starknet::eth_address::EthAddress;
use starknet::eth_signature::verify_eth_signature;
use starknet::secp256_trait::Signature;

pub const STARKNET_DOMAIN_TYPE_HASH: felt252 =
    0x1ff2f602e42168014d405a94f75e8a93d640751d71d16311266e140d8b0a210;
pub const STARKNET_ALIGNMENT_TYPE_HASH: felt252 =
    0x1c3fd5b316abf1443e323e79ed7281c70cfb77fade059c139b144d0974833b3;

#[starknet::interface]
pub trait ISRC6<TContractState> {
    fn is_valid_signature(
        self: @TContractState, hash: felt252, signature: Array<felt252>,
    ) -> felt252;
}

fn append_u128_hex_32(ref out: Array<u8>, mut x: u128) {
    let d16: NonZero<u128> = 16_u128.try_into().unwrap();
    let mut rev: Array<u8> = array![];
    let mut i: usize = 0;
    while i < 32 {
        let (q, r) = DivRem::div_rem(x, d16);
        let nib: u8 = r.try_into().unwrap();
        rev.append(if nib < 10 {
            48 + nib
        } else {
            87 + nib
        });
        x = q;
        i += 1;
    }
    let mut j: usize = 32;
    while j > 0 {
        j -= 1;
        out.append(*rev.at(j));
    }
}

fn pack_le_u64(bytes: Span<u8>, offset: usize, len: usize) -> u64 {
    let mut word: u64 = 0;
    let mut i: usize = len;
    while i > 0 {
        i -= 1;
        word = word * 256 + (*bytes.at(offset + i)).into();
    }
    word
}

/// Computes the standard EIP-191 Ethereum Signed Message hash for binding `starknet_player`
/// (`"\x19Ethereum Signed Message:\n90Loot Showcase Alignment:0x" + 64-hex(starknet_player)` = 118 bytes).
pub fn compute_alignment_msg_hash(starknet_player: ContractAddress) -> u256 {
    let mut words: Array<u64> = array![
        0x7565726568744519_u64, // "\x19Ethereu"
        0x64656e676953206d_u64, // "m Signed"
        0x6567617373654d20_u64, // " Message"
        0x746f6f4c30390a3a_u64, // ":\n90Loot"
        0x736163776f685320_u64, // " Showcas"
        0x6d6e67696c412065_u64, // "e Alignm"
    ];

    let val_felt: felt252 = starknet_player.into();
    let val_u256: u256 = val_felt.into();

    // Remaining 70 bytes: "ent:0x" (6 bytes) + 32 hex bytes(high) + 32 hex bytes(low)
    let mut tail: Array<u8> = array![0x65, 0x6e, 0x74, 0x3a, 0x30, 0x78];
    append_u128_hex_32(ref tail, val_u256.high);
    append_u128_hex_32(ref tail, val_u256.low);

    let span = tail.span();
    let mut wi: usize = 0;
    while wi < 8 {
        words.append(pack_le_u64(span, wi * 8, 8));
        wi += 1;
    }
    let last_word = pack_le_u64(span, 64, 6);

    // cairo_keccak returns little-endian u256; reverse words/bytes into big-endian for verify_eth_signature
    let le = cairo_keccak(ref words, last_word, 6);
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

pub fn compute_starknet_eligibility_leaf(
    starknet_wallet: ContractAddress,
    mult_bps: u16,
    starter_ink: u64,
    starter_exp: u32,
    starter_adv: u32,
    starter_deg: u32,
) -> felt252 {
    let wallet_felt: felt252 = starknet_wallet.into();
    let packs_felt = pack_starter_packs(starter_exp, starter_adv, starter_deg);
    poseidon_hash_span(array![wallet_felt, mult_bps.into(), starter_ink.into(), packs_felt].span())
}

/// Computes the exact SNIP-12 Revision 1 message hash matching starknet.js `typedData.getMessageHash`:
/// Domain: `{ name: 'Loot Showcase', version: 'v1', chainId: chain_id, revision: 1 }`
/// Message: `StarknetAlignment { player, contract }`
pub fn compute_starknet_alignment_msg_hash(
    starknet_wallet: ContractAddress,
    player: ContractAddress,
    contract: ContractAddress,
    chain_id: felt252,
) -> felt252 {
    let domain_hash = poseidon_hash_span(
        array![STARKNET_DOMAIN_TYPE_HASH, 'Loot Showcase', 'v1', chain_id, 1].span(),
    );
    let struct_hash = poseidon_hash_span(
        array![STARKNET_ALIGNMENT_TYPE_HASH, player.into(), contract.into()].span(),
    );
    poseidon_hash_span(
        array!['StarkNet Message', domain_hash, starknet_wallet.into(), struct_hash].span(),
    )
}

pub fn verify_starknet_alignment_signature(
    starknet_wallet: ContractAddress,
    player: ContractAddress,
    contract: ContractAddress,
    chain_id: felt252,
    signature: Span<felt252>,
) {
    if starknet_wallet == player {
        return;
    }
    let msg_hash = compute_starknet_alignment_msg_hash(starknet_wallet, player, contract, chain_id);
    let mut sig_arr: Array<felt252> = array![];
    let mut i: usize = 0;
    while i < signature.len() {
        sig_arr.append(*signature.at(i));
        i += 1;
    }
    let res = ISRC6Dispatcher { contract_address: starknet_wallet }
        .is_valid_signature(msg_hash, sig_arr);
    assert(res == starknet::VALIDATED, 'Invalid Starknet signature');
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
