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

fn append_bytes(ref out: Array<u8>, src: Span<u8>) {
    let mut i: usize = 0;
    while i < src.len() {
        out.append(*src.at(i));
        i += 1;
    }
}

/// Computes the domain-bound EIP-191 Ethereum Signed Message hash (v2):
/// Prefix (29 bytes): "\x19Ethereum Signed Message:\n249"
/// Message (249 bytes):
/// "Loot Showcase Alignment v2\nPlayer:0x<64>\nContract:0x<64>\nChain:0x<64>"
/// Total payload: 278 bytes (34 full LE u64 words + 6 remainder bytes).
pub fn compute_alignment_msg_hash(
    starknet_player: ContractAddress, contract: ContractAddress, chain_id: felt252,
) -> u256 {
    let mut bytes: Array<u8> = array![];

    // "\x19Ethereum Signed Message:\n249" (29 bytes)
    let prefix: Array<u8> = array![
        0x19, 0x45, 0x74, 0x68, 0x65, 0x72, 0x65, 0x75, 0x6d, 0x20, 0x53, 0x69, 0x67, 0x6e, 0x65,
        0x64, 0x20, 0x4d, 0x65, 0x73, 0x73, 0x61, 0x67, 0x65, 0x3a, 0x0a, 0x32, 0x34, 0x39,
    ];
    append_bytes(ref bytes, prefix.span());

    // "Loot Showcase Alignment v2\nPlayer:0x" (36 bytes)
    let header_player: Array<u8> = array![
        0x4c, 0x6f, 0x6f, 0x74, 0x20, 0x53, 0x68, 0x6f, 0x77, 0x63, 0x61, 0x73, 0x65, 0x20, 0x41,
        0x6c, 0x69, 0x67, 0x6e, 0x6d, 0x65, 0x6e, 0x74, 0x20, 0x76, 0x32, 0x0a, 0x50, 0x6c, 0x61,
        0x79, 0x65, 0x72, 0x3a, 0x30, 0x78,
    ];
    append_bytes(ref bytes, header_player.span());
    let player_u256: u256 = Into::<ContractAddress, felt252>::into(starknet_player).into();
    append_u128_hex_32(ref bytes, player_u256.high);
    append_u128_hex_32(ref bytes, player_u256.low);

    // "\nContract:0x" (12 bytes)
    let header_contract: Array<u8> = array![
        0x0a, 0x43, 0x6f, 0x6e, 0x74, 0x72, 0x61, 0x63, 0x74, 0x3a, 0x30, 0x78,
    ];
    append_bytes(ref bytes, header_contract.span());
    let contract_u256: u256 = Into::<ContractAddress, felt252>::into(contract).into();
    append_u128_hex_32(ref bytes, contract_u256.high);
    append_u128_hex_32(ref bytes, contract_u256.low);

    // "\nChain:0x" (9 bytes)
    let header_chain: Array<u8> = array![0x0a, 0x43, 0x68, 0x61, 0x69, 0x6e, 0x3a, 0x30, 0x78];
    append_bytes(ref bytes, header_chain.span());
    let chain_u256: u256 = chain_id.into();
    append_u128_hex_32(ref bytes, chain_u256.high);
    append_u128_hex_32(ref bytes, chain_u256.low);

    assert(bytes.len() == 278, 'Bad EIP-191 payload length');

    let span = bytes.span();
    let mut words: Array<u64> = array![];
    let mut wi: usize = 0;
    while wi < 34 {
        words.append(pack_le_u64(span, wi * 8, 8));
        wi += 1;
    }
    let last_word = pack_le_u64(span, 272, 6);

    // cairo_keccak returns little-endian u256; reverse words/bytes into big-endian for verify_eth_signature
    let le = cairo_keccak(ref words, last_word, 6);
    let low_rev = core::integer::u128_byte_reverse(le.high);
    let high_rev = core::integer::u128_byte_reverse(le.low);
    u256 { low: low_rev, high: high_rev }
}

pub fn verify_evm_alignment_signature(
    evm_address: EthAddress,
    starknet_player: ContractAddress,
    contract: ContractAddress,
    chain_id: felt252,
    sig_r: u256,
    sig_s: u256,
    y_parity: bool,
) {
    let msg_hash = compute_alignment_msg_hash(starknet_player, contract, chain_id);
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
