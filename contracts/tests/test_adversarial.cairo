// =====================================================================================
// LootShowcase — Adversarial, Exploit-PoC & Fuzz Suite
// -------------------------------------------------------------------------------------
// Test-name prefixes / markers:
//   exploit_poc_*  [EXPLOIT-POC]  PASSES WHILE THE VULNERABILITY EXISTS. Each asserts the
//                                 buggy outcome. After the fix lands, the test will fail and
//                                 must be inverted into a regression test.
//   info_*         [INFO]         Documents current design-level / non-exploitable behavior
//                                 (centralisation, testnet-only helpers, interop gaps).
//   adv_* / fuzz_* (defense)      Defense HOLDS. Must remain green.
// See: AUDIT report (artifact) for severity ranking & remediation.
// =====================================================================================

use core::ec::stark_curve;
use core::ec::{EcPointTrait, EcStateTrait};
use core::integer::u512_safe_div_rem_by_u256;
use core::num::traits::WideMul;
use core::poseidon::poseidon_hash_span;
use loot_showcase::alignment::{
    ISRC6, compute_alignment_msg_hash, compute_eligibility_leaf,
    compute_starknet_alignment_msg_hash, compute_starknet_eligibility_leaf,
    verify_poseidon_merkle_proof,
};
use loot_showcase::forge::{resolve_forge_recipe, validate_forge_recipe};
use loot_showcase::gacha::{expand_pack_skeletons, resolve_skeleton_badge_id};
use loot_showcase::loot_showcase::{
    ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait, ILootShowcaseSafeDispatcher,
    ILootShowcaseSafeDispatcherTrait,
};
use loot_showcase::showcase_nft::{
    IShowcaseNFTDispatcher, IShowcaseNFTDispatcherTrait, IShowcaseNFTSafeDispatcher,
    IShowcaseNFTSafeDispatcherTrait,
};
use loot_showcase::standards::{
    IERC1155_ID, IERC1155_METADATA_URI_ID, IERC721_ID, IERC721_METADATA_ID, ISRC5_ID,
};
use loot_showcase::types::{
    NONE_BIAS, PACK_ADVENTURER, PACK_DEGEN, PACK_EXPLORER, POST_SEASON_DURATION_SECS, PackStash,
    PackStashStorePacking, PendingForgeCommit, PendingForgeCommitStorePacking, PendingPackCommit,
    PendingPackCommitStorePacking, PlayerState, PlayerStateStorePacking, SEASON_DURATION_SECS,
    SECONDS_PER_DAY, ShowcaseGrid, ShowcaseGridStorePacking, ShowcaseSlot, WILDCARD_PROJECT,
    WILDCARD_SHAPE, decode_badge_id, default_player_state, empty_showcase_grid, encode_badge_id,
    get_forge_cost, get_pack_cost, is_wildcard_id,
};
use loot_showcase::vrf::{
    STARK_ORDER_U256, VRF_FALLBACK_BLOCKS, VRF_KIND_FORGE, VRF_KIND_PACK, VrfProof,
    compute_dleq_challenge, compute_forge_payload_hash, compute_pack_payload_hash,
    compute_vrf_input_hash, hash_to_curve, verify_ecvrf_proof,
};
use snforge_std::signature::secp256k1_curve::{
    Secp256k1CurveKeyPairImpl, Secp256k1CurveSignerImpl,
};
use snforge_std::signature::SignerTrait;
use snforge_std::{
    CheatSpan, ContractClassTrait, DeclareResultTrait, cheat_chain_id, declare, load,
    map_entry_address, start_cheat_block_hash, start_cheat_block_number,
    start_cheat_block_timestamp, start_cheat_caller_address, start_cheat_transaction_hash,
    stop_cheat_caller_address, store,
};
use starknet::ContractAddress;
use starknet::eth_address::EthAddress;
use starknet::eth_signature::{is_eth_signature_valid, public_key_point_to_eth_address};
use starknet::secp256_trait::Signature;
use starknet::secp256k1::Secp256k1Point;

// -------------------------------------------------------------------------------------
// Constants & fixtures
// -------------------------------------------------------------------------------------
const SEASON_START: u64 = 1_700_000_000;
const SECP_N: u256 = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
const VRF_SK: felt252 = 0x123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdf0;
const VRF_PK_X: felt252 = 0x55250c2e64771e60858b018ae0d8b98a324e2206bf597c9b3bc98cc0197dfbe;
const VRF_PK_Y: felt252 = 0x64ba606acd0aea10780508b5890d561ec8269498ae667a11d6358cf77d9406d;
const VRF_SK_ALT: felt252 = 0x07edcba9876543210fedcba9876543210fedcba9876543210fedcba987654321;

fn mul_mod_n(a: u256, b: u256) -> u256 {
    let prod = a.wide_mul(b);
    let (_, rem) = u512_safe_div_rem_by_u256(prod, STARK_ORDER_U256.try_into().unwrap());
    rem
}

fn add_mod_n(a: u256, b: u256) -> u256 {
    let rem_a = a % STARK_ORDER_U256;
    let rem_b = b % STARK_ORDER_U256;
    let diff = STARK_ORDER_U256 - rem_a;
    if rem_b >= diff {
        rem_b - diff
    } else {
        rem_a + rem_b
    }
}

fn vrf_pk_for(sk: felt252) -> (felt252, felt252) {
    let g_pt = EcPointTrait::new_nz(stark_curve::GEN_X, stark_curve::GEN_Y).unwrap();
    let mut state = EcStateTrait::init();
    state.add_mul(sk, g_pt);
    state.finalize_nz().unwrap().coordinates()
}

fn prove_vrf(sk: felt252, msg_hash: felt252) -> VrfProof {
    let g_pt = EcPointTrait::new_nz(stark_curve::GEN_X, stark_curve::GEN_Y).unwrap();
    let (pk_x, pk_y) = vrf_pk_for(sk);
    let h_pt = hash_to_curve(msg_hash);
    let mut gamma_state = EcStateTrait::init();
    gamma_state.add_mul(sk, h_pt);
    let (gamma_x, gamma_y) = gamma_state.finalize_nz().unwrap().coordinates();
    let (h_x, h_y) = h_pt.coordinates();

    let mut nonce_counter: u32 = 0;
    loop {
        let k_raw: u256 = poseidon_hash_span(
            array!['LOOT_VRF_NONCE_V1', sk, msg_hash, nonce_counter.into()].span(),
        )
            .into();
        let k_u = k_raw % STARK_ORDER_U256;
        if k_u != 0 {
            let k: felt252 = k_u.try_into().unwrap();
            let mut u_state = EcStateTrait::init();
            u_state.add_mul(k, g_pt);
            let (u_x, u_y) = u_state.finalize_nz().unwrap().coordinates();

            let mut v_state = EcStateTrait::init();
            v_state.add_mul(k, h_pt);
            let (v_x, v_y) = v_state.finalize_nz().unwrap().coordinates();

            let c = compute_dleq_challenge(
                msg_hash, pk_x, pk_y, h_x, h_y, gamma_x, gamma_y, u_x, u_y, v_x, v_y,
            );
            if c != 0 {
                let s_u = add_mod_n(k_u, mul_mod_n(c.into(), sk.into()));
                if s_u != 0 {
                    let s: felt252 = s_u.try_into().unwrap();
                    break VrfProof { gamma_x, gamma_y, c, s };
                }
            }
        }
        nonce_counter += 1;
    }
}

fn pack_msg_hash(c: ContractAddress, player: ContractAddress, chain_id: felt252) -> felt252 {
    let commit = d(c).get_pending_pack_commit(player);
    let payload_hash = compute_pack_payload_hash(
        commit.pack_type, commit.count, commit.bias, commit.base_nonce,
    );
    compute_vrf_input_hash(
        c, chain_id, player, VRF_KIND_PACK, commit.commit_id, commit.commit_block, payload_hash,
    )
}

fn forge_msg_hash(c: ContractAddress, player: ContractAddress, chain_id: felt252) -> felt252 {
    let (commit, recipes) = d(c).get_pending_forge_commit(player);
    let payload_hash = compute_forge_payload_hash(commit.base_nonce, recipes.span());
    compute_vrf_input_hash(
        c, chain_id, player, VRF_KIND_FORGE, commit.commit_id, commit.commit_block, payload_hash,
    )
}

fn open_packs_vrf(c: ContractAddress, p: ContractAddress, pt: u8, cnt: u32, bias: u8) -> Array<u16> {
    d(c).commit_open_packs(pt, cnt, bias);
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let proof = prove_vrf(VRF_SK, pack_msg_hash(c, p, chain_id));
    d(c).reveal_open_packs(p, proof)
}

// Known-good EIP-191 v2 key (derives EVM 0xfcad…377c), mirrors main suite fixture.
const VEC_SK: u256 = 0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef;
const VEC_SIBLING: felt252 = 0x999999;

fn sign_vec_evm(
    player: ContractAddress, contract: ContractAddress, chain_id: felt252,
) -> (u256, u256, bool) {
    let kp = Secp256k1CurveKeyPairImpl::from_secret_key(VEC_SK);
    let msg = compute_alignment_msg_hash(player, contract, chain_id);
    let (r, s0) = kp.sign(msg).unwrap();
    let s = if s0 > SECP_N / 2 {
        SECP_N - s0
    } else {
        s0
    };
    let y = !is_eth_signature_valid(msg, Signature { r, s, y_parity: false }, vec_evm()).is_ok();
    (r, s, y)
}

// Badge ids used throughout (tier-1)*64 + project*4 + shape
const T5_P0_S0: u16 = 256;
const T5_P0_S1: u16 = 257;
const T5_P1_S0: u16 = 260;
const T4_P0_S0: u16 = 192;
const T4_WILD: u16 = 323;
const T5_WILD: u16 = 324;

fn addr(x: felt252) -> ContractAddress {
    x.try_into().unwrap()
}
fn owner() -> ContractAddress {
    addr(0x111111)
}
fn alice() -> ContractAddress {
    addr(0x123456) // bound to the EIP-191 vector
}
fn bob() -> ContractAddress {
    addr(0x654321)
}
fn carol() -> ContractAddress {
    addr(0xC4A01)
}
fn vec_evm() -> EthAddress {
    let v: felt252 = 0xfcad0b19bb29d4674531d6f115237e16afce377c;
    v.try_into().unwrap()
}

fn sorted_pair(a: felt252, b: felt252) -> felt252 {
    let au: u256 = a.into();
    let bu: u256 = b.into();
    if au <= bu {
        poseidon_hash_span(array![a, b].span())
    } else {
        poseidon_hash_span(array![b, a].span())
    }
}

fn vec_evm_root() -> felt252 {
    sorted_pair(compute_eligibility_leaf(vec_evm(), 20000, 600, 1, 1, 1), VEC_SIBLING)
}

fn deploy_stack_with_roots(
    evm_root: felt252, sn_root: felt252,
) -> (ContractAddress, ContractAddress, ContractAddress) {
    let renderer_cls = declare("ShowcaseSvgRenderer").unwrap().contract_class();
    let (renderer_addr, _) = renderer_cls.deploy(@array![]).unwrap();

    let class = declare("LootShowcase").unwrap().contract_class();
    let calldata = array![
        owner().into(), SEASON_START.into(), evm_root, sn_root, VRF_PK_X, VRF_PK_Y,
        renderer_addr.into(),
    ];
    let (c, _) = class.deploy(@calldata).unwrap();
    start_cheat_block_timestamp(c, SEASON_START + 100);
    start_cheat_block_number(c, 100);

    let nft_cls = declare("ShowcaseNFT").unwrap().contract_class();
    let (nft_addr, _) = nft_cls.deploy(@array![c.into()]).unwrap();
    start_cheat_caller_address(c, owner());
    d(c).set_showcase_nft(nft_addr);
    stop_cheat_caller_address(c);

    (c, nft_addr, renderer_addr)
}

fn deploy_with_roots(evm_root: felt252, sn_root: felt252) -> ContractAddress {
    let (c, _, _) = deploy_stack_with_roots(evm_root, sn_root);
    c
}

fn nft_d(a: ContractAddress) -> IShowcaseNFTDispatcher {
    IShowcaseNFTDispatcher { contract_address: a }
}

fn nft_sd(a: ContractAddress) -> IShowcaseNFTSafeDispatcher {
    IShowcaseNFTSafeDispatcher { contract_address: a }
}
fn deploy_default() -> ContractAddress {
    deploy_with_roots(vec_evm_root(), 0)
}
fn d(c: ContractAddress) -> ILootShowcaseDispatcher {
    ILootShowcaseDispatcher { contract_address: c }
}
fn sd(c: ContractAddress) -> ILootShowcaseSafeDispatcher {
    ILootShowcaseSafeDispatcher { contract_address: c }
}
fn set_day(c: ContractAddress, day: u64) {
    start_cheat_block_timestamp(c, SEASON_START + (day - 1) * SECONDS_PER_DAY + 100);
}

// ---- Storage seeding via snforge `store` (bypasses gameplay to reach edge states fast) ----
fn state_slot(p: ContractAddress) -> felt252 {
    map_entry_address(selector!("player_states"), array![p.into()].span())
}
fn stash_slot(p: ContractAddress) -> felt252 {
    map_entry_address(selector!("pack_stashes"), array![p.into()].span())
}
fn grid_slot(p: ContractAddress) -> felt252 {
    map_entry_address(selector!("showcase_grids"), array![p.into()].span())
}
fn seed_badge(c: ContractAddress, p: ContractAddress, id: u16, amount: u32) {
    let slot = map_entry_address(selector!("badge_balances"), array![p.into(), id.into()].span());
    store(c, slot, array![amount.into()].span());
}
fn seed_ink(c: ContractAddress, p: ContractAddress, ink: u64) {
    let mut st = default_player_state();
    st.ink_balance = ink;
    store(c, state_slot(p), array![PlayerStateStorePacking::pack(st)].span());
}
fn seed_stash(c: ContractAddress, p: ContractAddress, exp: u32, adv: u32, deg: u32) {
    let st = PackStash {
        explorer_packs: exp,
        adventurer_packs: adv,
        degen_packs: deg,
        explorer_nonce: 0,
        adventurer_nonce: 0,
        degen_nonce: 0,
    };
    store(c, stash_slot(p), array![PackStashStorePacking::pack(st)].span());
}
fn raw(c: ContractAddress, slot: felt252) -> felt252 {
    *load(c, slot, 1).at(0)
}
fn bal(c: ContractAddress, p: ContractAddress, id: u16) -> u256 {
    d(c).balance_of(p, id.into())
}
fn ink_of(c: ContractAddress, p: ContractAddress) -> u64 {
    d(c).get_player_snapshot(p).state.ink_balance
}

// ---- Revert assertion helpers (first panic felt is the original error) ----
fn assert_err<T, +Drop<T>>(res: Result<T, Array<felt252>>, expected: felt252) {
    match res {
        Result::Ok(_) => core::panic_with_felt252('expected revert, got Ok'),
        Result::Err(data) => {
            assert(data.len() > 0, 'empty panic data');
            assert(*data.at(0) == expected, *data.at(0));
        },
    }
}
fn assert_err_any<T, +Drop<T>>(res: Result<T, Array<felt252>>) {
    match res {
        Result::Ok(_) => core::panic_with_felt252('expected revert, got Ok'),
        Result::Err(_) => {},
    }
}

// =====================================================================================
// Mock contracts
// =====================================================================================

// ---- 1. Configurable malicious / bogus SRC6 wallet ----
#[starknet::interface]
pub trait IBogusSrc6Admin<T> {
    fn configure(ref self: T, ret: felt252, do_panic: bool, expected_hash: felt252);
}

#[starknet::contract]
mod BogusSrc6 {
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};
    use super::{IBogusSrc6Admin, ISRC6};

    #[storage]
    struct Storage {
        ret: felt252,
        do_panic: bool,
        expected_hash: felt252,
    }

    #[abi(embed_v0)]
    impl AdminImpl of IBogusSrc6Admin<ContractState> {
        fn configure(ref self: ContractState, ret: felt252, do_panic: bool, expected_hash: felt252) {
            self.ret.write(ret);
            self.do_panic.write(do_panic);
            self.expected_hash.write(expected_hash);
        }
    }

    #[abi(embed_v0)]
    impl Src6Impl of ISRC6<ContractState> {
        fn is_valid_signature(
            self: @ContractState, hash: felt252, signature: Array<felt252>,
        ) -> felt252 {
            let _ = signature;
            if self.do_panic.read() {
                core::panic_with_felt252('MALICIOUS_SRC6_PANIC');
            }
            let expected = self.expected_hash.read();
            if expected != 0 {
                return if hash == expected {
                    starknet::VALIDATED
                } else {
                    0
                };
            }
            self.ret.read()
        }
    }
}

// ---- 2. Reentrant SRC6 wallet: re-enters LootShowcase (via attacker player) mid-verification ----
#[starknet::interface]
pub trait IReentrantWallet<T> {
    // Same selector as ISRC6::is_valid_signature but with `ref self` (no static-call on Starknet).
    fn is_valid_signature(ref self: T, hash: felt252, signature: Array<felt252>) -> felt252;
    fn set_hook(ref self: T, hook: ContractAddress);
    fn reentries(self: @T) -> u32;
}

#[starknet::interface]
pub trait IAttackerPlayer<T> {
    fn setup(
        ref self: T,
        target: ContractAddress,
        wallet: ContractAddress,
        mode: u8,
        mult_bps: u16,
        starter_ink: u64,
        starter_adv: u32,
    );
    fn attack(ref self: T);
    fn on_reenter(ref self: T);
    fn claim_faucet(ref self: T) -> u64;
}

#[starknet::contract]
mod ReentrantSrc6Wallet {
    use starknet::ContractAddress;
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};
    use super::{IAttackerPlayerDispatcher, IAttackerPlayerDispatcherTrait, IReentrantWallet};

    #[storage]
    struct Storage {
        hook: ContractAddress,
        reentries: u32,
    }

    #[abi(embed_v0)]
    impl WalletImpl of IReentrantWallet<ContractState> {
        fn is_valid_signature(
            ref self: ContractState, hash: felt252, signature: Array<felt252>,
        ) -> felt252 {
            let _ = hash;
            let _ = signature;
            if self.reentries.read() == 0 {
                self.reentries.write(1);
                IAttackerPlayerDispatcher { contract_address: self.hook.read() }.on_reenter();
            }
            starknet::VALIDATED
        }
        fn set_hook(ref self: ContractState, hook: ContractAddress) {
            self.hook.write(hook);
        }
        fn reentries(self: @ContractState) -> u32 {
            self.reentries.read()
        }
    }
}

#[starknet::contract]
mod AttackerPlayer {
    use loot_showcase::loot_showcase::{ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait};
    use loot_showcase::types::{PACK_ADVENTURER, PACK_EXPLORER};
    use starknet::ContractAddress;
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};
    use super::IAttackerPlayer;

    #[storage]
    struct Storage {
        target: ContractAddress,
        wallet: ContractAddress,
        mode: u8,
        mult_bps: u16,
        starter_ink: u64,
        starter_adv: u32,
    }

    #[generate_trait]
    impl Internal of InternalTrait {
        fn align(self: @ContractState) {
            let empty: Array<felt252> = array![];
            let proof: Array<felt252> = array![];
            ILootShowcaseDispatcher { contract_address: self.target.read() }
                .align_starknet_wallet(
                    self.wallet.read(),
                    empty.span(),
                    self.mult_bps.read(),
                    self.starter_ink.read(),
                    0,
                    self.starter_adv.read(),
                    0,
                    proof.span(),
                );
        }
    }

    #[abi(embed_v0)]
    impl AttackerImpl of IAttackerPlayer<ContractState> {
        fn setup(
            ref self: ContractState,
            target: ContractAddress,
            wallet: ContractAddress,
            mode: u8,
            mult_bps: u16,
            starter_ink: u64,
            starter_adv: u32,
        ) {
            self.target.write(target);
            self.wallet.write(wallet);
            self.mode.write(mode);
            self.mult_bps.write(mult_bps);
            self.starter_ink.write(starter_ink);
            self.starter_adv.write(starter_adv);
        }
        fn attack(ref self: ContractState) {
            self.align();
        }
        fn on_reenter(ref self: ContractState) {
            let ls = ILootShowcaseDispatcher { contract_address: self.target.read() };
            if self.mode.read() == 1 {
                // Nested alignment (claimed flag not yet written) + spend the starter INK.
                self.align();
                ls.buy_packs(PACK_ADVENTURER, 1);
            } else {
                // Claim today's faucet + spend it; outer stale write resets last_claim_day & INK.
                ls.claim_daily_faucet();
                ls.buy_packs(PACK_EXPLORER, 1);
            }
        }
        fn claim_faucet(ref self: ContractState) -> u64 {
            ILootShowcaseDispatcher { contract_address: self.target.read() }.claim_daily_faucet()
        }
    }
}

// ---- 3. Revert-reroll gacha player: attempts commit + reveal and aborts unless pull is rare ----
#[starknet::interface]
pub trait IRerollPlayer<T> {
    fn prepare(ref self: T, target: ContractAddress);
    fn commit_pack(ref self: T) -> u64;
    fn reveal_or_revert(ref self: T, proof: VrfProof, min_rare: u32) -> Array<u16>;
}

#[starknet::contract]
mod RerollPlayer {
    use loot_showcase::loot_showcase::{ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait};
    use loot_showcase::types::{NONE_BIAS, PACK_EXPLORER};
    use loot_showcase::vrf::VrfProof;
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};
    use starknet::{ContractAddress, get_contract_address};
    use super::IRerollPlayer;

    #[storage]
    struct Storage {
        target: ContractAddress,
    }

    #[abi(embed_v0)]
    impl RerollImpl of IRerollPlayer<ContractState> {
        fn prepare(ref self: ContractState, target: ContractAddress) {
            self.target.write(target);
            let ls = ILootShowcaseDispatcher { contract_address: target };
            ls.claim_daily_faucet(); // 330 INK on day 1
            ls.buy_packs(PACK_EXPLORER, 1);
        }
        fn commit_pack(ref self: ContractState) -> u64 {
            ILootShowcaseDispatcher { contract_address: self.target.read() }
                .commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS)
        }
        fn reveal_or_revert(ref self: ContractState, proof: VrfProof, min_rare: u32) -> Array<u16> {
            let ids = ILootShowcaseDispatcher { contract_address: self.target.read() }
                .reveal_open_packs(get_contract_address(), proof);
            let mut rare: u32 = 0;
            for id in ids.span() {
                if *id < 256 || *id >= 320 {
                    rare += 1;
                }
            }
            assert(rare >= min_rare, 'REROLL');
            ids
        }
    }
}

fn deploy_bogus() -> (ContractAddress, IBogusSrc6AdminDispatcher) {
    let class = declare("BogusSrc6").unwrap().contract_class();
    let (a, _) = class.deploy(@array![]).unwrap();
    (a, IBogusSrc6AdminDispatcher { contract_address: a })
}

// =====================================================================================
// A. Badge-ID validation, duplicates & batch atomicity
// =====================================================================================

#[test]
fn adv_storage_seeding_sanity() {
    let c = deploy_default();
    seed_badge(c, alice(), T5_P0_S0, 7);
    seed_ink(c, alice(), 1234);
    seed_stash(c, alice(), 3, 2, 1);
    assert(bal(c, alice(), T5_P0_S0) == 7, 'badge seed');
    assert(ink_of(c, alice()) == 1234, 'ink seed');
    let s = d(c).get_player_snapshot(alice()).pack_stash;
    assert(s.explorer_packs == 3 && s.adventurer_packs == 2 && s.degen_packs == 1, 'stash seed');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_forge_duplicate_ids_require_three_physical_copies() {
    let c = deploy_default();
    seed_badge(c, alice(), T5_P0_S0, 2);
    start_cheat_caller_address(c, alice());
    assert_err(sd(c).forge_badges(T5_P0_S0, T5_P0_S0, T5_P0_S0), 'Insufficient badge balance');
    assert(bal(c, alice(), T5_P0_S0) == 2, 'balance mutated on revert');

    // Each duplicate permutation (b1==b2, b1==b3, b2==b3) must burn 2+1 via commit_forge.
    seed_badge(c, alice(), T5_P0_S0, 1);
    seed_badge(c, alice(), T5_P0_S1, 5);
    assert_err(
        sd(c).commit_forge(array![(T5_P0_S0, T5_P0_S0, T5_P0_S1)].span()),
        'Insufficient badge balance',
    );
    assert_err(
        sd(c).commit_forge(array![(T5_P0_S0, T5_P0_S1, T5_P0_S0)].span()),
        'Insufficient badge balance',
    );
    assert_err(
        sd(c).commit_forge(array![(T5_P0_S1, T5_P0_S0, T5_P0_S0)].span()),
        'Insufficient badge balance',
    );
    assert(bal(c, alice(), T5_P0_S0) == 1 && bal(c, alice(), T5_P0_S1) == 5, 'atomicity');

    seed_badge(c, alice(), T5_P0_S0, 3);
    let out = d(c).forge_badges(T5_P0_S0, T5_P0_S0, T5_P0_S0);
    assert(bal(c, alice(), T5_P0_S0) == 0, 'must burn exactly 3');
    assert(out == T4_P0_S0 && bal(c, alice(), out) == 1, 'wrong forge output');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_forge_rejects_invalid_and_cross_tier_ids() {
    let c = deploy_default();
    seed_badge(c, alice(), T5_P0_S0, 3);
    seed_ink(c, alice(), 10_000);
    start_cheat_caller_address(c, alice());
    assert_err(sd(c).forge_badges(325, T5_P0_S0, T5_P0_S0), 'Invalid badge id');
    assert_err(sd(c).forge_badges(T5_P0_S0, 65535, T5_P0_S0), 'Invalid badge id');
    assert_err(sd(c).forge_badges(T5_P0_S0, T5_P0_S0, 1000), 'Invalid badge id');
    // Wildcard of a different tier
    assert_err(sd(c).forge_badges(T5_P0_S0, T5_P0_S0, T4_WILD), 'Mismatched badge tiers');
    // Wildcard + two different projects
    assert_err(sd(c).forge_badges(T5_P0_S0, T5_P1_S0, T5_WILD), 'Wildcard needs 2 same project');
    // Tier-1 inputs (ids 0..63) can never be forged
    assert_err(sd(c).forge_badges(0, 0, 0), 'T1 cannot be forged');
    // Two/three wildcards
    assert_err(sd(c).forge_badges(T5_WILD, T5_WILD, T5_P0_S0), 'Max 1 wildcard per forge');
    assert_err(sd(c).forge_badges(T5_WILD, T5_WILD, T5_WILD), 'Max 1 wildcard per forge');
    assert(bal(c, alice(), T5_P0_S0) == 3 && ink_of(c, alice()) == 10_000, 'state leaked');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_forge_batch_mixed_valid_invalid_is_atomic() {
    let c = deploy_default();
    seed_ink(c, alice(), 1000);
    seed_badge(c, alice(), T5_P0_S0, 3);
    seed_badge(c, alice(), T5_P1_S0, 3);
    start_cheat_caller_address(c, alice());

    // valid recipe, then invalid id
    let r1 = array![(T5_P0_S0, T5_P0_S0, T5_P0_S0), (T5_P1_S0, T5_P1_S0, 999_u16)];
    assert_err(sd(c).forge_batch(r1.span()), 'Invalid badge id');
    assert_err(sd(c).commit_forge(r1.span()), 'Invalid badge id');
    assert(bal(c, alice(), T5_P0_S0) == 3, 'recipe #1 burn leaked');
    assert(bal(c, alice(), T4_P0_S0) == 0, 'recipe #1 mint leaked');

    // double-spend: the same 3 copies referenced twice
    let r2 = array![(T5_P0_S0, T5_P0_S0, T5_P0_S0), (T5_P0_S0, T5_P0_S0, T5_P0_S0)];
    assert_err(sd(c).forge_batch(r2.span()), 'Insufficient badge balance');
    assert_err(sd(c).commit_forge(r2.span()), 'Insufficient badge balance');
    assert(bal(c, alice(), T5_P0_S0) == 3, 'double-spend leaked');

    // INK exhausted mid-batch (T4 -> T3 costs 110 each, only 150 INK)
    seed_ink(c, alice(), 150);
    seed_badge(c, alice(), T4_P0_S0, 6);
    let r3 = array![(T4_P0_S0, T4_P0_S0, T4_P0_S0), (T4_P0_S0, T4_P0_S0, T4_P0_S0)];
    assert_err(sd(c).forge_batch(r3.span()), 'Insufficient INK');
    assert_err(sd(c).commit_forge(r3.span()), 'Insufficient INK');
    assert(ink_of(c, alice()) == 150 && bal(c, alice(), T4_P0_S0) == 6, 'ink batch leaked');

    // Random forge recipes (mixed shape or mixed project) rejected on instant 1-tx path
    let random_recipe = array![(T5_P0_S0, T5_P0_S0, T5_P0_S1)];
    assert_err(sd(c).forge_badges(T5_P0_S0, T5_P0_S0, T5_P0_S1), 'Random forge requires commit');
    assert_err(sd(c).forge_batch(random_recipe.span()), 'Random forge requires commit');
    // Wildcard with identical regular shapes IS deterministic
    seed_badge(c, alice(), T5_WILD, 1);
    assert(validate_forge_recipe(T5_P0_S0, T5_P0_S0, T5_WILD).is_deterministic, 'wc same shape det');
    assert(!validate_forge_recipe(T5_P0_S0, T5_P0_S1, T5_WILD).is_deterministic, 'wc diff shape rand');
    assert(d(c).forge_badges(T5_P0_S0, T5_P0_S0, T5_WILD) == T4_P0_S0, 'det wc forge');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_forge_batch_size_bounds() {
    let c = deploy_default();
    start_cheat_caller_address(c, alice());
    let empty: Array<(u16, u16, u16)> = array![];
    assert_err(sd(c).forge_batch(empty.span()), 'Invalid batch size');
    assert_err(sd(c).commit_forge(empty.span()), 'Invalid batch size');
    let mut big: Array<(u16, u16, u16)> = array![];
    for _ in 0..21_u32 {
        big.append((T5_P0_S0, T5_P0_S0, T5_P0_S0));
    }
    assert_err(sd(c).forge_batch(big.span()), 'Invalid batch size');
    assert_err(sd(c).commit_forge(big.span()), 'Invalid batch size');
}

#[test]
fn info_forge_batch_allows_chaining_outputs_into_later_recipes() {
    // [INFO] Outputs are credited immediately, so recipe N+1 may consume recipe N's output.
    let c = deploy_default();
    seed_ink(c, alice(), 110);
    seed_badge(c, alice(), T5_P0_S0, 9);
    start_cheat_caller_address(c, alice());
    let r = array![
        (T5_P0_S0, T5_P0_S0, T5_P0_S0), (T5_P0_S0, T5_P0_S0, T5_P0_S0),
        (T5_P0_S0, T5_P0_S0, T5_P0_S0), (T4_P0_S0, T4_P0_S0, T4_P0_S0),
    ];
    let out = d(c).forge_batch(r.span());
    assert(*out.at(3) == encode_badge_id(3, 0, 0), 'chain T5->T4->T3');
    assert(bal(c, alice(), T4_P0_S0) == 0 && ink_of(c, alice()) == 0, 'chain accounting');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_commit_open_packs_bounds_type_and_bias() {
    let c = deploy_default();
    seed_stash(c, alice(), 25, 25, 25);
    let before = raw(c, stash_slot(alice()));
    start_cheat_caller_address(c, alice());
    assert_err(sd(c).commit_open_packs(PACK_EXPLORER, 0, NONE_BIAS), 'Invalid batch size');
    assert_err(sd(c).commit_open_packs(PACK_EXPLORER, 21, NONE_BIAS), 'Invalid batch size');
    assert_err(sd(c).commit_open_packs(PACK_EXPLORER, 0xffffffff, NONE_BIAS), 'Invalid batch size');
    assert_err(sd(c).commit_open_packs(3, 1, NONE_BIAS), 'Invalid pack type');
    assert_err(sd(c).commit_open_packs(255, 1, NONE_BIAS), 'Invalid pack type');
    // [REGRESSION I-03] invalid pack_type + non-NONE bias now cleanly reports 'Invalid pack type'
    assert_err(sd(c).commit_open_packs(7, 1, 0), 'Invalid pack type');
    assert_err(sd(c).commit_open_packs(PACK_EXPLORER, 1, 4), 'Invalid shape bias');
    assert_err(sd(c).commit_open_packs(PACK_EXPLORER, 1, 254), 'Invalid shape bias');
    assert_err(sd(c).commit_open_packs(PACK_DEGEN, 1, 16), 'Invalid project bias');
    assert_err(sd(c).commit_open_packs(PACK_ADVENTURER, 1, 16), 'Invalid project bias');
    assert(raw(c, stash_slot(alice())) == before, 'stash mutated on revert');

    seed_stash(c, alice(), 2, 0, 0);
    assert_err(sd(c).commit_open_packs(PACK_EXPLORER, 3, NONE_BIAS), 'Insufficient Explorer packs');
    assert_err(sd(c).commit_open_packs(PACK_ADVENTURER, 1, NONE_BIAS), 'Insufficient Adventurer packs');
    assert_err(sd(c).commit_open_packs(PACK_DEGEN, 1, NONE_BIAS), 'Insufficient Degen packs');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_buy_packs_bounds_and_insufficient_ink() {
    let c = deploy_default();
    seed_ink(c, alice(), 199);
    start_cheat_caller_address(c, alice());
    assert_err(sd(c).buy_packs(PACK_EXPLORER, 0), 'Invalid pack count');
    assert_err(sd(c).buy_packs(PACK_EXPLORER, 21), 'Invalid pack count');
    assert_err(sd(c).buy_packs(PACK_EXPLORER, 0xffffffff), 'Invalid pack count');
    assert_err(sd(c).buy_packs(3, 1), 'Invalid pack type');
    assert_err(sd(c).buy_packs(PACK_EXPLORER, 1), 'Insufficient INK');
    assert(ink_of(c, alice()) == 199, 'ink mutated on revert');
}

// =====================================================================================
// B. Cryptography — EIP-191 secp256k1 lane
// =====================================================================================

#[feature("safe_dispatcher")]
fn align_vec(
    c: ContractAddress, r: u256, s: u256, y: bool, evm: EthAddress, mult: u16, ink: u64,
    proof: Span<felt252>,
) -> Result<(), Array<felt252>> {
    sd(c).align_evm_wallet(evm, r, s, y, mult, ink, 1, 1, 1, proof)
}

#[test]
fn adv_evm_signature_malleability_and_range_checks() {
    let c = deploy_default();
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let (r, s, y) = sign_vec_evm(alice(), c, chain_id);
    let proof = array![VEC_SIBLING];
    start_cheat_caller_address(c, alice());
    // High-s twin (r, N - s, !y) -> rejected by corelib low-s rule
    assert_err(align_vec(c, r, SECP_N - s, !y, vec_evm(), 20000, 600, proof.span()), 'Signature out of range');
    // Zero / out-of-range r and s
    assert_err(align_vec(c, 0, s, y, vec_evm(), 20000, 600, proof.span()), 'Signature out of range');
    assert_err(align_vec(c, r, 0, y, vec_evm(), 20000, 600, proof.span()), 'Signature out of range');
    assert_err(align_vec(c, SECP_N, s, y, vec_evm(), 20000, 600, proof.span()), 'Signature out of range');
    assert_err(align_vec(c, r, SECP_N, y, vec_evm(), 20000, 600, proof.span()), 'Signature out of range');
    let max: u256 = core::num::traits::Bounded::MAX;
    assert_err(align_vec(c, max, max, y, vec_evm(), 20000, 600, proof.span()), 'Signature out of range');
    // Wrong y_parity recovers a different key
    assert_err_any(align_vec(c, r, s, !y, vec_evm(), 20000, 600, proof.span()));
    // Zero EthAddress
    let zero_eth: EthAddress = 0.try_into().unwrap();
    assert_err(align_vec(c, r, s, y, zero_eth, 20000, 600, proof.span()), 'Invalid signature');
    // After all failures the legit alignment still works exactly once
    align_vec(c, r, s, y, vec_evm(), 20000, 600, proof.span()).unwrap();
    assert_err(align_vec(c, r, s, y, vec_evm(), 20000, 600, proof.span()), 'Player already aligned');
    stop_cheat_caller_address(c);
    start_cheat_caller_address(c, bob());
    assert_err(align_vec(c, r, s, y, vec_evm(), 20000, 600, proof.span()), 'EVM wallet already claimed');
}

#[test]
fn adv_evm_signature_bound_to_caller() {
    let c = deploy_default();
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let (r, s, y) = sign_vec_evm(alice(), c, chain_id);
    start_cheat_caller_address(c, bob());
    let proof = array![VEC_SIBLING];
    assert_err(align_vec(c, r, s, y, vec_evm(), 20000, 600, proof.span()), 'Invalid signature');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_evm_merkle_tampering_rejected() {
    let c = deploy_default();
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let (r, s, y) = sign_vec_evm(alice(), c, chain_id);
    start_cheat_caller_address(c, alice());
    let ok = array![VEC_SIBLING];
    assert_err(align_vec(c, r, s, y, vec_evm(), 20001, 600, ok.span()), 'Invalid holder multiplier');
    assert_err(align_vec(c, r, s, y, vec_evm(), 25000, 600, ok.span()), 'Invalid holder multiplier');
    assert_err(align_vec(c, r, s, y, vec_evm(), 9999, 600, ok.span()), 'Invalid holder multiplier');
    assert_err(align_vec(c, r, s, y, vec_evm(), 65535, 600, ok.span()), 'Invalid holder multiplier');
    assert_err(align_vec(c, r, s, y, vec_evm(), 19999, 600, ok.span()), 'Invalid Merkle proof');
    assert_err(align_vec(c, r, s, y, vec_evm(), 20000, 601, ok.span()), 'Invalid Merkle proof');
    let bad_sib = array![VEC_SIBLING + 1];
    assert_err(align_vec(c, r, s, y, vec_evm(), 20000, 600, bad_sib.span()), 'Invalid Merkle proof');
    let extra = array![VEC_SIBLING, 0x1];
    assert_err(align_vec(c, r, s, y, vec_evm(), 20000, 600, extra.span()), 'Invalid Merkle proof');
    let empty: Array<felt252> = array![];
    assert_err(align_vec(c, r, s, y, vec_evm(), 20000, 600, empty.span()), 'Invalid Merkle proof');
    // Supplying the root itself / the leaf as a proof element
    let root_as_proof = array![vec_evm_root()];
    assert_err(align_vec(c, r, s, y, vec_evm(), 20000, 600, root_as_proof.span()), 'Invalid Merkle proof');
    // Tampered starter packs (5th..7th leaf fields)
    assert_err(
        sd(c).align_evm_wallet(vec_evm(), r, s, y, 20000, 600, 2, 1, 1, ok.span()),
        'Invalid Merkle proof',
    );
    assert(!d(c).is_evm_aligned(vec_evm()), 'no partial alignment');
    assert(ink_of(c, alice()) == 0, 'no partial ink');
}

#[test]
#[fuzzer(runs: 12, seed: 0x5eed)]
#[feature("safe_dispatcher")]
fn fuzz_evm_alignment_random_keys_low_s_only(raw_sk: u256) {
    let sk = (raw_sk % (SECP_N - 1)) + 1;
    let kp = Secp256k1CurveKeyPairImpl::from_secret_key(sk);
    let evm: EthAddress = public_key_point_to_eth_address::<Secp256k1Point>(kp.public_key);
    let c = deploy_with_roots(compute_eligibility_leaf(evm, 12345, 100, 0, 0, 0), 0);
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let msg = compute_alignment_msg_hash(alice(), c, chain_id);
    let (r, s0) = kp.sign(msg).unwrap();
    let half = SECP_N / 2;
    let s = if s0 > half {
        SECP_N - s0
    } else {
        s0
    };
    let y = !is_eth_signature_valid(msg, Signature { r, s, y_parity: false }, evm).is_ok();
    assert(is_eth_signature_valid(msg, Signature { r, s, y_parity: y }, evm).is_ok(), 'low-s');
    assert(
        is_eth_signature_valid(msg, Signature { r, s: SECP_N - s, y_parity: !y }, evm).is_err(),
        'high-s twin accepted',
    );

    let empty: Array<felt252> = array![];
    start_cheat_caller_address(c, bob());
    assert_err(
        sd(c).align_evm_wallet(evm, r, s, y, 12345, 100, 0, 0, 0, empty.span()), 'Invalid signature',
    );
    stop_cheat_caller_address(c);
    start_cheat_caller_address(c, alice());
    d(c).align_evm_wallet(evm, r, s, y, 12345, 100, 0, 0, 0, empty.span());
    assert(d(c).is_evm_aligned(evm), 'random key alignment');
    assert(d(c).get_player_snapshot(alice()).state.holder_mult_bps == 12345, 'mult');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_evm_signature_bound_to_chain_and_contract() {
    // [REGRESSION L-01] EIP-191 v2 binds (player, contract, chain_id). A valid signature for
    // (alice, c1, 'SN_SEPOLIA') MUST revert on another contract address or another chain id.
    let c1 = deploy_default();
    let c2 = deploy_default();
    cheat_chain_id(c1, 'SN_SEPOLIA', CheatSpan::Indefinite);
    cheat_chain_id(c2, 'SN_SEPOLIA', CheatSpan::Indefinite);
    let (r, s, y) = sign_vec_evm(alice(), c1, 'SN_SEPOLIA');
    let proof = array![VEC_SIBLING];

    // Cross-contract replay fails
    start_cheat_caller_address(c2, alice());
    assert_err(align_vec(c2, r, s, y, vec_evm(), 20000, 600, proof.span()), 'Invalid signature');
    stop_cheat_caller_address(c2);

    // Cross-chain replay fails
    cheat_chain_id(c1, 'SN_MAIN', CheatSpan::TargetCalls(1));
    start_cheat_caller_address(c1, alice());
    assert_err(align_vec(c1, r, s, y, vec_evm(), 20000, 600, proof.span()), 'Invalid signature');

    // Original domain succeeds
    d(c1).align_evm_wallet(vec_evm(), r, s, y, 20000, 600, 1, 1, 1, proof.span());
    assert(d(c1).is_evm_aligned(vec_evm()), 'valid domain aligns');
}

// =====================================================================================
// B2. Cryptography — Starknet SRC6 / SNIP-12 lane
// =====================================================================================

#[test]
#[feature("safe_dispatcher")]
fn adv_starknet_bogus_magic_values_rejected() {
    let (w, admin) = deploy_bogus();
    let leaf = compute_starknet_eligibility_leaf(w, 15000, 100, 0, 0, 0);
    let c = deploy_with_roots(0, leaf);
    let empty: Array<felt252> = array![];
    start_cheat_caller_address(c, alice());
    let bogus: Array<felt252> = array![0, 1, 'VALID' + 1, 'valid', 'INVALID', -1];
    for v in bogus.span() {
        admin.configure(*v, false, 0);
        assert_err(
            sd(c).align_starknet_wallet(w, empty.span(), 15000, 100, 0, 0, 0, empty.span()),
            'Invalid Starknet signature',
        );
    }
    // A panicking SRC6 wallet reverts the whole call
    admin.configure(starknet::VALIDATED, true, 0);
    assert_err_any(sd(c).align_starknet_wallet(w, empty.span(), 15000, 100, 0, 0, 0, empty.span()));
    // Zero wallet
    assert_err(
        sd(c).align_starknet_wallet(addr(0), empty.span(), 15000, 100, 0, 0, 0, empty.span()),
        'Invalid Starknet wallet',
    );
    assert(!d(c).is_starknet_aligned(w), 'no partial alignment');
    assert(ink_of(c, alice()) == 0, 'no ink leaked');
}

// NOTE: align_starknet_wallet(<undeployed address>) cannot be expressed in snforge 0.65 (the VM
// raises an uncatchable hint error, even under #[should_panic]). It is covered live instead by
// scripts/probe-sepolia-defenses.mjs ("undeployed SRC6 wallet").

#[test]
#[feature("safe_dispatcher")]
fn adv_starknet_always_valid_wallet_still_needs_merkle_leaf() {
    let (w, admin) = deploy_bogus();
    admin.configure(starknet::VALIDATED, false, 0);
    let c = deploy_with_roots(0, 0x1234); // root unrelated to w
    let empty: Array<felt252> = array![];
    start_cheat_caller_address(c, alice());
    assert_err(
        sd(c).align_starknet_wallet(w, empty.span(), 20000, 1_000_000, 20, 20, 20, empty.span()),
        'Starter reward exceeds cap',
    );
    assert_err(
        sd(c).align_starknet_wallet(w, empty.span(), 20000, 10_000, 21, 0, 0, empty.span()),
        'Starter reward exceeds cap',
    );
    assert_err(
        sd(c).align_starknet_wallet(w, empty.span(), 20000, 10_000, 20, 20, 20, empty.span()),
        'Invalid Merkle proof',
    );
    assert_err(
        sd(c).align_starknet_wallet(w, empty.span(), 20001, 0, 0, 0, 0, empty.span()),
        'Invalid holder multiplier',
    );
    assert_err(
        sd(c).align_starknet_wallet(w, empty.span(), 25000, 0, 0, 0, 0, empty.span()),
        'Invalid holder multiplier',
    );
}

#[test]
#[feature("safe_dispatcher")]
fn adv_starknet_signature_bound_to_player_contract_and_chain() {
    let (w, admin) = deploy_bogus();
    let leaf = compute_starknet_eligibility_leaf(w, 20000, 50, 0, 0, 0);
    let c1 = deploy_with_roots(0, leaf);
    let c2 = deploy_with_roots(0, leaf);
    cheat_chain_id(c1, 'SN_SEPOLIA', CheatSpan::Indefinite);
    cheat_chain_id(c2, 'SN_SEPOLIA', CheatSpan::Indefinite);
    // Wallet accepts ONLY the SNIP-12 hash for (player = alice, contract = c1, SN_SEPOLIA)
    admin.configure(0, false, compute_starknet_alignment_msg_hash(w, alice(), c1, 'SN_SEPOLIA'));
    let empty: Array<felt252> = array![];

    // cross-player
    start_cheat_caller_address(c1, bob());
    assert_err(
        sd(c1).align_starknet_wallet(w, empty.span(), 20000, 50, 0, 0, 0, empty.span()),
        'Invalid Starknet signature',
    );
    stop_cheat_caller_address(c1);
    // cross-contract
    start_cheat_caller_address(c2, alice());
    assert_err(
        sd(c2).align_starknet_wallet(w, empty.span(), 20000, 50, 0, 0, 0, empty.span()),
        'Invalid Starknet signature',
    );
    // cross-chain
    cheat_chain_id(c1, 'SN_MAIN', CheatSpan::TargetCalls(1));
    start_cheat_caller_address(c1, alice());
    assert_err(
        sd(c1).align_starknet_wallet(w, empty.span(), 20000, 50, 0, 0, 0, empty.span()),
        'Invalid Starknet signature',
    );
    // legit
    d(c1).align_starknet_wallet(w, empty.span(), 20000, 50, 0, 0, 0, empty.span());
    assert(d(c1).get_player_snapshot(alice()).state.holder_mult_bps == 20000, 'legit align');
    assert_err(
        sd(c1).align_starknet_wallet(w, empty.span(), 20000, 50, 0, 0, 0, empty.span()),
        'Starknet lane already aligned',
    );
}

#[test]
#[feature("safe_dispatcher")]
fn adv_cross_lane_leaf_replay_rejected_with_distinct_roots() {
    // An EVM-lane proof cannot satisfy the Starknet root.
    let evm_root = vec_evm_root();
    let c = deploy_with_roots(evm_root, 0x4242);
    let evm_as_sn: ContractAddress = addr(0xfcad0b19bb29d4674531d6f115237e16afce377c);
    start_cheat_caller_address(c, evm_as_sn); // self-shortcut path (no SRC6 call)
    let proof = array![VEC_SIBLING];
    let empty: Array<felt252> = array![];
    assert_err(
        sd(c).align_starknet_wallet(evm_as_sn, empty.span(), 20000, 600, 1, 1, 1, proof.span()),
        'Invalid Merkle proof',
    );
}

#[test]
fn info_lane_leaves_lack_domain_separation() {
    // [INFO] EVM and Starknet leaves share the same preimage layout. If both roots were ever set
    // to the same (combined) tree, an EVM leaf would be accepted on the Starknet lane by a caller
    // whose address numerically equals the EVM address (infeasible in practice: ~2^91 work).
    let c = deploy_with_roots(vec_evm_root(), vec_evm_root());
    let evm_as_sn: ContractAddress = addr(0xfcad0b19bb29d4674531d6f115237e16afce377c);
    assert(
        compute_eligibility_leaf(vec_evm(), 20000, 600, 1, 1, 1) == compute_starknet_eligibility_leaf(
            evm_as_sn, 20000, 600, 1, 1, 1,
        ),
        'leaf layouts identical',
    );
    start_cheat_caller_address(c, evm_as_sn);
    let proof = array![VEC_SIBLING];
    let empty: Array<felt252> = array![];
    d(c).align_starknet_wallet(evm_as_sn, empty.span(), 20000, 600, 1, 1, 1, proof.span());
    assert(d(c).is_starknet_aligned(evm_as_sn), 'cross-lane leaf accepted');
}

// ---- Reentrancy through is_valid_signature (stale PlayerState overwrite) ----

fn setup_reentrancy(mode: u8) -> (ContractAddress, ContractAddress, ContractAddress) {
    let c = deploy_with_roots(0, 0);
    let wclass = declare("ReentrantSrc6Wallet").unwrap().contract_class();
    let (w, _) = wclass.deploy(@array![]).unwrap();
    let pclass = declare("AttackerPlayer").unwrap().contract_class();
    let (p, _) = pclass.deploy(@array![]).unwrap();
    IReentrantWalletDispatcher { contract_address: w }.set_hook(p);
    IAttackerPlayerDispatcher { contract_address: p }.setup(c, w, mode, 10000, 400, 1);
    // Owner publishes a Starknet root containing the (attacker-controlled, eligible) wallet.
    let leaf = compute_starknet_eligibility_leaf(w, 10000, 400, 0, 1, 0);
    start_cheat_caller_address(c, owner());
    d(c).set_starknet_eligibility_merkle_root(leaf);
    stop_cheat_caller_address(c);
    (c, w, p)
}

#[test]
fn control_honest_starknet_alignment_baseline() {
    // Baseline for the exploit PoCs below: honest alignment yields 400 INK + 1 Adventurer pack.
    let (w, admin) = deploy_bogus();
    admin.configure(starknet::VALIDATED, false, 0);
    let c = deploy_with_roots(0, compute_starknet_eligibility_leaf(w, 10000, 400, 0, 1, 0));
    let empty: Array<felt252> = array![];
    start_cheat_caller_address(c, alice());
    d(c).align_starknet_wallet(w, empty.span(), 10000, 400, 0, 1, 0, empty.span());
    let snap = d(c).get_player_snapshot(alice());
    assert(snap.state.ink_balance == 400, 'baseline ink');
    assert(snap.pack_stash.adventurer_packs == 1, 'baseline packs');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_reentrant_src6_blocked_mode1() {
    // [REGRESSION H-01] ReentrancyGuard + CEI block malicious SRC6 wallet re-entry (mode 1).
    let (c, w, p) = setup_reentrancy(1);
    let safe_attacker = IAttackerPlayerSafeDispatcher { contract_address: p };
    match safe_attacker.attack() {
        Result::Ok(_) => core::panic_with_felt252('expected reentrancy revert'),
        Result::Err(_) => {},
    }
    let snap = d(c).get_player_snapshot(p);
    assert(!d(c).is_starknet_aligned(w), 'claimed flag rolled back');
    assert(snap.state.ink_balance == 0, 'no ink granted');
    assert(snap.pack_stash.adventurer_packs == 0, 'no packs granted');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_reentrant_src6_blocked_mode2() {
    // [REGRESSION H-01] ReentrancyGuard + CEI block faucet-reset re-entry (mode 2).
    let (c, w, p) = setup_reentrancy(2);
    let safe_attacker = IAttackerPlayerSafeDispatcher { contract_address: p };
    match safe_attacker.attack() {
        Result::Ok(_) => core::panic_with_felt252('expected reentrancy revert'),
        Result::Err(_) => {},
    }
    let snap = d(c).get_player_snapshot(p);
    assert(!d(c).is_starknet_aligned(w), 'claimed flag rolled back');
    assert(snap.state.last_claim_day == 0, 'faucet untouched');
    assert(snap.pack_stash.explorer_packs == 0, 'no packs kept');
    assert(snap.state.ink_balance == 0, 'no ink leaked');
}

// =====================================================================================
// C. Integer bounds, truncation & season boundaries
// =====================================================================================

#[test]
#[feature("safe_dispatcher")]
fn adv_erc1155_u256_ids_never_alias_into_u16() {
    let c = deploy_default();
    seed_badge(c, alice(), 0, 5);
    start_cheat_caller_address(c, alice());
    let empty: Array<felt252> = array![];
    let ids: Array<u256> = array![
        65536, 65536 * 3, 325, 0xffff, u256 { low: 0, high: 1 }, u256 { low: 256, high: 1 },
        core::num::traits::Bounded::MAX,
    ];
    for id in ids.span() {
        assert_err(sd(c).safe_transfer_from(alice(), bob(), *id, 1, empty.span()), 'Invalid badge id');
        assert_err(sd(c).balance_of(alice(), *id), 'Invalid badge id');
    }
    assert(bal(c, alice(), 0) == 5 && bal(c, bob(), 0) == 0, 'badge 0 aliased');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_erc1155_value_overflow_and_overdraw() {
    let c = deploy_default();
    seed_badge(c, alice(), T5_P0_S0, 5);
    start_cheat_caller_address(c, alice());
    let e: Array<felt252> = array![];
    let id: u256 = T5_P0_S0.into();
    assert_err(sd(c).safe_transfer_from(alice(), bob(), id, 0x100000000, e.span()), 'Amount overflow');
    assert_err(sd(c).safe_transfer_from(alice(), bob(), id, u256 { low: 5, high: 1 }, e.span()), 'Amount overflow');
    assert_err(sd(c).safe_transfer_from(alice(), bob(), id, 6, e.span()), 'Insufficient badge balance');
    assert(bal(c, alice(), T5_P0_S0) == 5 && bal(c, bob(), T5_P0_S0) == 0, 'leak');
}

#[test]
#[fuzzer(runs: 48, seed: 0xa11a5)]
#[feature("safe_dispatcher")]
fn fuzz_erc1155_transfer_id_value(sel: u8, raw_lo: u128, raw_hi: u128, raw_value: u128) {
    let c = deploy_default();
    seed_badge(c, alice(), 0, 11); // aliasing canary
    let k = sel % 4;
    let id: u256 = if k == 0 {
        u256 { low: raw_lo % 325, high: 0 }
    } else if k == 1 {
        u256 { low: (raw_lo % 0xffff + 1) * 65536, high: 0 } // multiples of 2^16
    } else if k == 2 {
        u256 { low: raw_lo, high: raw_hi % 4 + 1 }
    } else {
        u256 { low: raw_lo, high: 0 }
    };
    let value: u256 = (raw_value % 12).into();
    let valid_id = id < 325;
    if valid_id && id != 0 {
        seed_badge(c, alice(), id.try_into().unwrap(), 7);
    }
    let start_bal: u256 = if !valid_id {
        0
    } else if id == 0 {
        11
    } else {
        7
    };
    start_cheat_caller_address(c, alice());
    let e: Array<felt252> = array![];
    let res = sd(c).safe_transfer_from(alice(), bob(), id, value, e.span());
    let expect_ok = valid_id && value <= start_bal;
    match res {
        Result::Ok(_) => {
            assert(expect_ok, 'unexpected success');
            let bid: u16 = id.try_into().unwrap();
            assert(bal(c, alice(), bid) == start_bal - value, 'sender');
            assert(bal(c, bob(), bid) == value, 'recipient');
        },
        Result::Err(_) => {
            assert(!expect_ok, 'unexpected revert');
            if valid_id {
                let bid: u16 = id.try_into().unwrap();
                assert(bal(c, alice(), bid) == start_bal, 'revert leak');
            }
        },
    }
    if id != 0 {
        assert(bal(c, alice(), 0) == 11 && bal(c, bob(), 0) == 0, 'badge 0 aliased');
    }
}

#[test]
#[fuzzer(runs: 40, seed: 0x5107)]
#[feature("safe_dispatcher")]
fn fuzz_inscribe_slot_id_bounds_atomic(slot_id: u8) {
    let c = deploy_default();
    seed_ink(c, alice(), 10);
    seed_badge(c, alice(), T5_P0_S0, 1);
    let grid_before = raw(c, grid_slot(alice()));
    start_cheat_caller_address(c, alice());
    let res = sd(c).inscribe_slot(slot_id, T5_P0_S0);
    if slot_id >= 1 && slot_id <= 8 {
        res.unwrap();
        assert(ink_of(c, alice()) == 0 && bal(c, alice(), T5_P0_S0) == 0, 'inscribe cost');
    } else {
        assert_err(res, 'Invalid showcase slot id');
        assert(ink_of(c, alice()) == 10, 'ink leaked');
        assert(bal(c, alice(), T5_P0_S0) == 1, 'badge leaked');
        assert(raw(c, grid_slot(alice())) == grid_before, 'grid leaked');
    }
}

#[test]
#[feature("safe_dispatcher")]
fn adv_inscribe_rejects_wildcards_invalid_ids_and_unowned() {
    let c = deploy_default();
    seed_ink(c, alice(), 1000);
    start_cheat_caller_address(c, alice());
    let mut id: u16 = 320;
    while id < 325 {
        seed_badge(c, alice(), id, 1);
        assert_err(sd(c).inscribe_slot(1, id), 'Wildcards cannot inscribe');
        id += 1;
    }
    assert_err(sd(c).inscribe_slot(1, 325), 'Invalid badge id');
    assert_err(sd(c).inscribe_slot(1, 65535), 'Invalid badge id');
    assert_err(sd(c).inscribe_slot(1, T5_P0_S0), 'Insufficient badge balance');
    assert(ink_of(c, alice()) == 1000, 'ink leaked');
}

#[test]
fn info_inscribe_overwrites_slot_and_destroys_previous_badge() {
    // [INFO] Re-inscribing an occupied slot silently burns the previous badge (frontend parity).
    let c = deploy_default();
    seed_ink(c, alice(), 100);
    seed_badge(c, alice(), T5_P0_S0, 1);
    seed_badge(c, alice(), T5_P1_S0, 1);
    start_cheat_caller_address(c, alice());
    d(c).inscribe_slot(1, T5_P0_S0);
    d(c).inscribe_slot(1, T5_P1_S0);
    let snap = d(c).get_player_snapshot(alice());
    assert(snap.showcase.slot1 == ShowcaseSlot { tier: 5, project: 1, shape: 0 }, 'overwritten');
    assert(bal(c, alice(), T5_P0_S0) == 0, 'first badge gone, no refund');
}

#[test]
#[fuzzer(runs: 40, seed: 0xca1)]
#[feature("safe_dispatcher")]
fn fuzz_calendar_day_bounds(day: u8) {
    let c = deploy_default();
    let mut i: u8 = 1;
    while i <= 40 {
        set_day(c, i.into());
        start_cheat_caller_address(c, alice());
        d(c).claim_daily_faucet();
        i += 1;
    }
    let before = raw(c, state_slot(alice()));
    let res = sd(c).claim_calendar_day(day);
    if day >= 1 && day <= 40 {
        res.unwrap();
        assert_err(sd(c).claim_calendar_day(day), 'Already claimed calendar day');
    } else {
        assert_err(res, 'Invalid calendar day');
        assert(raw(c, state_slot(alice())) == before, 'state leaked');
    }
}

#[test]
#[feature("safe_dispatcher")]
fn adv_calendar_future_day_locked() {
    let c = deploy_default();
    // [REGRESSION M-01] Day 1 with 0 check-ins is locked; jumping to Day 20 with 1 check-in only unlocks Day 1.
    set_day(c, 1);
    start_cheat_caller_address(c, alice());
    assert_err(sd(c).claim_calendar_day(1), 'Calendar day locked');
    set_day(c, 20);
    d(c).claim_daily_faucet(); // total_checkins = 1
    assert_err(sd(c).claim_calendar_day(2), 'Calendar day locked');
    assert_err(sd(c).claim_calendar_day(40), 'Calendar day locked');
    d(c).claim_calendar_day(1);
}

#[test]
#[feature("safe_dispatcher")]
fn adv_before_season_start_everything_reverts_without_underflow() {
    let c = deploy_default();
    seed_ink(c, alice(), 10_000);
    seed_stash(c, alice(), 1, 1, 1);
    seed_badge(c, alice(), T5_P0_S0, 3);
    let proof = array![VEC_SIBLING];
    let e: Array<felt252> = array![];
    let tss: Array<u64> = array![0, 1, SEASON_START - 1];
    for ts in tss.span() {
        start_cheat_block_timestamp(c, *ts);
        start_cheat_caller_address(c, alice());
        assert_err(sd(c).claim_daily_faucet(), 'Season has not started');
        assert_err(sd(c).claim_calendar_day(1), 'Season has not started');
        assert_err(sd(c).buy_packs(PACK_EXPLORER, 1), 'Season has not started');
        assert_err(sd(c).commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS), 'Season has not started');
        assert_err(sd(c).forge_badges(T5_P0_S0, T5_P0_S0, T5_P0_S0), 'Season has not started');
        assert_err(
            sd(c).commit_forge(array![(T5_P0_S0, T5_P0_S0, T5_P0_S1)].span()),
            'Season has not started',
        );
        assert_err(sd(c).inscribe_slot(1, T5_P0_S0), 'Season has not started');
        assert_err(
            sd(c).align_evm_wallet(vec_evm(), 1, 1, true, 20000, 600, 1, 1, 1, proof.span()),
            'Season has not started',
        );
        assert_err(
            sd(c).align_starknet_wallet(alice(), e.span(), 10000, 0, 0, 0, 0, e.span()),
            'Season has not started',
        );
        // views must not underflow
        let (_, _, day, _) = d(c).get_season_info();
        assert(day == 0, 'pre-season day');
        assert(d(c).get_player_snapshot(alice()).current_season_day == 0, 'pre-season snap');
    }
}

#[test]
#[feature("safe_dispatcher")]
fn adv_season_end_boundary_is_exclusive() {
    let c = deploy_default();
    let end = SEASON_START + SEASON_DURATION_SECS;
    start_cheat_caller_address(c, alice());
    start_cheat_block_timestamp(c, end - 1);
    d(c).claim_daily_faucet(); // last valid second
    start_cheat_block_timestamp(c, end);
    assert_err(sd(c).claim_calendar_day(1), 'Season frozen at Day 50');
    assert_err(sd(c).buy_packs(PACK_EXPLORER, 1), 'Season frozen at Day 50');
    start_cheat_block_timestamp(c, 0xffffffffffffffff);
    assert_err(sd(c).claim_daily_faucet(), 'Season frozen at Day 50');
    let (_, _, day, _) = d(c).get_season_info();
    assert(day == 50, 'clamped to 50');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_testnet_advance_days_bounds() {
    let c = deploy_default();
    start_cheat_caller_address(c, alice());
    assert_err(sd(c).testnet_advance_days(0), 'Invalid day advance');
    assert_err(sd(c).testnet_advance_days(51), 'Invalid day advance');
    assert_err(sd(c).testnet_advance_days(255), 'Invalid day advance');
    for _ in 0..7_u32 {
        d(c).testnet_advance_days(50); // 350
    }
    d(c).testnet_advance_days(15); // 365
    assert_err(sd(c).testnet_advance_days(1), 'Day offset limit reached');
    // Isolation: bob's clock untouched
    assert(d(c).get_player_snapshot(bob()).current_season_day == 1, 'isolation');
}

#[test]
fn adv_streak_resets_on_new_season_week_and_accumulates_within_week() {
    // [REGRESSION L-04] Streak uses Season-week (day - 1) / 7: accumulates within a week and
    // resets to 1 when crossing into a new Season-week.
    let c = deploy_default();
    start_cheat_caller_address(c, alice());
    d(c).claim_daily_faucet(); // Day 1 (Week 0) -> streak 1
    assert(d(c).get_player_snapshot(alice()).state.current_streak == 1, 'd1 streak');
    set_day(c, 5);
    d(c).claim_daily_faucet(); // Day 5 (Week 0) -> streak 2
    assert(d(c).get_player_snapshot(alice()).state.current_streak == 2, 'd5 same week');
    set_day(c, 8);
    d(c).claim_daily_faucet(); // Day 8 (Week 1) -> reset to 1
    assert(d(c).get_player_snapshot(alice()).state.current_streak == 1, 'd8 new week');
    set_day(c, 30);
    d(c).claim_daily_faucet(); // Day 30 (Week 4) -> reset to 1
    assert(d(c).get_player_snapshot(alice()).state.current_streak == 1, 'd30 new week');
}

// =====================================================================================
// D. Bit-packing (StorePacking) collision / round-trip fuzzing
// =====================================================================================

#[test]
#[fuzzer(runs: 256, seed: 0xb175)]
fn fuzz_player_state_packing_roundtrip(
    ink: u64, lcd: u8, streak: u8, mult: u16, boost: u8, fcd: u8, tc: u8, mask: u64, flags: u8,
) {
    let st = PlayerState {
        ink_balance: ink,
        last_claim_day: lcd,
        current_streak: streak,
        holder_mult_bps: mult,
        calendar_boost_pct: boost,
        first_claim_day: fcd,
        total_checkins: tc,
        calendar_claimed_mask: mask & 0xffffffffff,
        shiny: (flags & 1) != 0,
        aligned: (flags & 2) != 0,
        showcase_minted: (flags & 4) != 0,
        starknet_aligned: (flags & 8) != 0,
    };
    let packed = PlayerStateStorePacking::pack(st);
    assert(PlayerStateStorePacking::unpack(packed) == st, 'PlayerState roundtrip');
}

#[test]
fn adv_player_state_max_fields_do_not_bleed() {
    let max = PlayerState {
        ink_balance: 0xffffffffffffffff,
        last_claim_day: 0xff,
        current_streak: 0xff,
        holder_mult_bps: 0xffff,
        calendar_boost_pct: 0xff,
        first_claim_day: 0xff,
        total_checkins: 0xff,
        calendar_claimed_mask: 0xffffffffff,
        shiny: true,
        aligned: true,
        showcase_minted: true,
        starknet_aligned: true,
    };
    assert(PlayerStateStorePacking::unpack(PlayerStateStorePacking::pack(max)) == max, 'max');
    // Each single-field max with all others zero must not leak into neighbours.
    let mut z = default_player_state();
    z.holder_mult_bps = 0;
    z.ink_balance = 0xffffffffffffffff;
    let r = PlayerStateStorePacking::unpack(PlayerStateStorePacking::pack(z));
    assert(r.last_claim_day == 0 && r.ink_balance == 0xffffffffffffffff, 'ink bleed');
    let mut z2 = default_player_state();
    z2.first_claim_day = 0xff;
    let r2 = PlayerStateStorePacking::unpack(PlayerStateStorePacking::pack(z2));
    assert(r2.calendar_boost_pct == 0 && r2.first_claim_day == 0xff && r2.total_checkins == 0, 'fcd bleed');
    let mut z3 = default_player_state();
    z3.total_checkins = 0xff;
    let r3 = PlayerStateStorePacking::unpack(PlayerStateStorePacking::pack(z3));
    assert(r3.first_claim_day == 0 && r3.total_checkins == 0xff && r3.calendar_claimed_mask == 0, 'tc bleed');
}

#[test]
fn info_player_state_mask_truncated_to_40_bits() {
    // [INFO] Bits >= 40 of calendar_claimed_mask are silently dropped (unreachable: day <= 40).
    let mut st = default_player_state();
    st.calendar_claimed_mask = 0x10000000001;
    let r = PlayerStateStorePacking::unpack(PlayerStateStorePacking::pack(st));
    assert(r.calendar_claimed_mask == 1, 'mask truncated');
    assert(!r.shiny, 'no bleed into shiny');
}

fn slot_from(word: u256) -> ShowcaseSlot {
    let tier: u8 = (word % 6).try_into().unwrap();
    if tier == 0 {
        return ShowcaseSlot { tier: 0, project: 0, shape: 0 };
    }
    let project: u8 = ((word / 6) % 16).try_into().unwrap();
    let shape: u8 = ((word / 96) % 4).try_into().unwrap();
    ShowcaseSlot { tier, project, shape }
}

#[test]
#[fuzzer(runs: 256, seed: 0x6e1d)]
fn fuzz_showcase_grid_packing_roundtrip(seed: felt252) {
    let mut words: Array<u256> = array![];
    for i in 0..8_u32 {
        words.append(poseidon_hash_span(array![seed, i.into()].span()).into());
    }
    let g = ShowcaseGrid {
        slot1: slot_from(*words.at(0)),
        slot2: slot_from(*words.at(1)),
        slot3: slot_from(*words.at(2)),
        slot4: slot_from(*words.at(3)),
        slot5: slot_from(*words.at(4)),
        slot6: slot_from(*words.at(5)),
        slot7: slot_from(*words.at(6)),
        slot8: slot_from(*words.at(7)),
    };
    let packed = ShowcaseGridStorePacking::pack(g);
    let pu: u256 = packed.into();
    assert(pu < 0x10000000000000000000000, 'grid exceeds 88 bits');
    assert(ShowcaseGridStorePacking::unpack(packed) == g, 'ShowcaseGrid roundtrip');
}

#[test]
fn info_showcase_slot_packing_masks_out_of_range_fields() {
    // [INFO] pack_slot masks tier&7 / project&31 / shape&7. Out-of-range values (unreachable via
    // decode_badge_id) would alias silently, e.g. tier 8 -> empty slot.
    let mut g = empty_showcase_grid();
    g.slot1 = ShowcaseSlot { tier: 8, project: 3, shape: 1 };
    g.slot2 = ShowcaseSlot { tier: 1, project: 33, shape: 0 };
    let r = ShowcaseGridStorePacking::unpack(ShowcaseGridStorePacking::pack(g));
    assert(r.slot1.tier == 0, 'tier 8 aliased to empty');
    assert(r.slot2.project == 1, 'project 33 aliased to 1');
}

#[test]
#[fuzzer(runs: 256, seed: 0x57a5)]
fn fuzz_pack_stash_packing_roundtrip(a: u32, b: u32, c_: u32, x: u32, y: u32, z: u32) {
    let st = PackStash {
        explorer_packs: a,
        adventurer_packs: b,
        degen_packs: c_,
        explorer_nonce: x,
        adventurer_nonce: y,
        degen_nonce: z,
    };
    assert(PackStashStorePacking::unpack(PackStashStorePacking::pack(st)) == st, 'PackStash');
}

#[test]
#[fuzzer(runs: 256, seed: 0x1d5)]
fn fuzz_badge_id_codec_bijective(raw_id: u16) {
    let id = raw_id % 325;
    let (t, p, s) = decode_badge_id(id);
    assert(t >= 1 && t <= 5, 'tier range');
    assert(encode_badge_id(t, p, s) == id, 'codec bijection');
    assert(is_wildcard_id(id) == (p == WILDCARD_PROJECT && s == WILDCARD_SHAPE), 'wildcard flag');
}

// =====================================================================================
// E. ERC-1155 / ERC-721 transfer edge cases
// =====================================================================================

#[test]
#[feature("safe_dispatcher")]
fn adv_erc1155_authorization_self_zero_and_operator() {
    let c = deploy_default();
    seed_badge(c, alice(), T5_P0_S0, 5);
    let e: Array<felt252> = array![];
    let id: u256 = T5_P0_S0.into();

    // unauthorised operator
    start_cheat_caller_address(c, bob());
    assert_err(sd(c).safe_transfer_from(alice(), bob(), id, 1, e.span()), 'Not authorized');
    stop_cheat_caller_address(c);

    // zero recipient / self-approval
    start_cheat_caller_address(c, alice());
    assert_err(sd(c).safe_transfer_from(alice(), addr(0), id, 1, e.span()), 'Transfer to zero address');
    assert_err(sd(c).set_approval_for_all(alice(), true), 'Cannot approve self');
    // self-transfer is a no-op on balance; zero-value transfer is allowed [INFO]
    d(c).safe_transfer_from(alice(), alice(), id, 3, e.span());
    assert(bal(c, alice(), T5_P0_S0) == 5, 'self-transfer changed balance');
    d(c).safe_transfer_from(alice(), bob(), id, 0, e.span());
    assert(bal(c, bob(), T5_P0_S0) == 0, 'zero-value moved funds');
    d(c).set_approval_for_all(bob(), true);
    stop_cheat_caller_address(c);

    // approved operator can move; then revoke
    start_cheat_caller_address(c, bob());
    d(c).safe_transfer_from(alice(), carol(), id, 2, e.span());
    assert(bal(c, carol(), T5_P0_S0) == 2, 'operator move');
    // operator approval is per-owner, not global
    seed_badge(c, carol(), T5_P1_S0, 1);
    assert_err(
        sd(c).safe_transfer_from(carol(), bob(), T5_P1_S0.into(), 1, e.span()), 'Not authorized',
    );
    stop_cheat_caller_address(c);
    start_cheat_caller_address(c, alice());
    d(c).set_approval_for_all(bob(), false);
    stop_cheat_caller_address(c);
    start_cheat_caller_address(c, bob());
    assert_err(sd(c).safe_transfer_from(alice(), carol(), id, 1, e.span()), 'Not authorized');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_showcase_erc721_soulbound_and_unlock_rules() {
    let (c, nft, _) = deploy_stack_with_roots(vec_evm_root(), 0);
    let token: u256 = {
        let f: felt252 = alice().into();
        f.into()
    };
    let end = SEASON_START + SEASON_DURATION_SECS;
    start_cheat_caller_address(c, alice());
    d(c).claim_daily_faucet(); // no longer implicitly mints Showcase
    assert(d(c).owner_of_showcase(token) == addr(0), 'not implicitly minted');
    assert_err(nft_sd(nft).owner_of(token), 'ERC721: invalid token ID');
    assert_err(nft_sd(nft).token_uri(token), 'ERC721: invalid token ID');

    start_cheat_block_timestamp(c, end - 1);
    assert_err(sd(c).mint_showcase(), 'Mint locked until Day 50');

    start_cheat_block_timestamp(c, end);
    d(c).mint_showcase();
    assert(d(c).owner_of_showcase(token) == alice(), 'minted');
    assert(nft_d(nft).owner_of(token) == alice(), 'erc721 owner');
    assert(nft_d(nft).total_supply() == 1, 'supply 1');
    assert_err(sd(c).mint_showcase(), 'Showcase already minted');
    stop_cheat_caller_address(c);

    // Unauthorized transfers & zero recipient fail on ShowcaseNFT
    start_cheat_caller_address(nft, bob());
    assert_err(nft_sd(nft).transfer_from(alice(), bob(), token), 'ERC721: unauthorized caller');
    let bob_token: u256 = {
        let f: felt252 = bob().into();
        f.into()
    };
    assert_err(nft_sd(nft).transfer_from(bob(), carol(), bob_token), 'ERC721: invalid token ID');
    stop_cheat_caller_address(nft);

    start_cheat_caller_address(nft, alice());
    assert_err(nft_sd(nft).transfer_from(alice(), addr(0), token), 'ERC721: invalid receiver');
    nft_d(nft).approve(bob(), token);
    assert(nft_d(nft).get_approved(token) == bob(), 'approved');
    stop_cheat_caller_address(nft);

    // Approved spender transfers and approval clears automatically
    start_cheat_caller_address(nft, bob());
    nft_d(nft).transfer_from(alice(), bob(), token);
    assert(nft_d(nft).owner_of(token) == bob(), 'transferred');
    assert(nft_d(nft).get_approved(token) == addr(0), 'approval cleared');
    nft_d(nft).safeTransferFrom(bob(), carol(), token, array![].span());
    assert(nft_d(nft).ownerOf(token) == carol(), 'second hop camel');

    // token ids outside felt252 / ContractAddress range
    let max: u256 = core::num::traits::Bounded::MAX;
    assert_err(sd(c).owner_of_showcase(max), 'Invalid showcase token id');
    let above_addr: u256 = 0x800000000000000000000000000000000000000000000000000000000000000;
    assert_err(sd(c).owner_of_showcase(above_addr), 'Invalid creator');
}

#[test]
fn info_testnet_offset_bypasses_showcase_soulbound() {
    // [INFO][TESTNET-ONLY] mint_showcase uses the owner's private day offset, so a player can
    // self-advance 50 days, mint, and trade the ShowcaseNFT on real Day 1. Remove for mainnet.
    let (c, nft, _) = deploy_stack_with_roots(vec_evm_root(), 0);
    let token: u256 = {
        let f: felt252 = alice().into();
        f.into()
    };
    start_cheat_caller_address(c, alice());
    d(c).claim_daily_faucet();
    d(c).testnet_advance_days(50);
    d(c).mint_showcase();
    stop_cheat_caller_address(c);
    start_cheat_caller_address(nft, alice());
    nft_d(nft).transfer_from(alice(), bob(), token);
    assert(d(c).owner_of_showcase(token) == bob(), 'soulbound bypassed on day 1');
    let (_, _, real_day, _) = d(c).get_season_info();
    assert(real_day == 1, 'real day 1');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_badges_frozen_after_day_50_and_post_season_lifecycle() {
    // [REGRESSION] Season Days 1..50: badges tradable, swap locked.
    // Post-Season Days 51..57: badge transfers frozen, inscribe costs 0 INK, swap enabled.
    // Minting locks further inscribe/swap and unlocks ERC-721 transfer.
    // After Day 57: inscribe/swap locked, un-minted players can still mint_showcase().
    let c = deploy_default();
    let end = SEASON_START + SEASON_DURATION_SECS;
    let post_end = end + POST_SEASON_DURATION_SECS;
    assert(d(c).get_post_season_end_timestamp() == post_end, 'post_season_end');

    seed_badge(c, alice(), T5_P0_S0, 2);
    seed_badge(c, alice(), T5_P1_S0, 2);
    seed_ink(c, alice(), 10);
    let e: Array<felt252> = array![];

    // Season active: transfer allowed, swap blocked
    start_cheat_caller_address(c, alice());
    d(c).safe_transfer_from(alice(), bob(), T5_P0_S0.into(), 1, e.span());
    d(c).inscribe_slot(1, T5_P0_S0); // costs 10 INK during Season -> 0 INK left
    assert(ink_of(c, alice()) == 0, 'season inscribe cost');
    assert_err(sd(c).swap_showcase_slots(1, 2), 'Only available in post-season');

    // Receiver advanced past Day 50 -> transfer blocked too
    stop_cheat_caller_address(c);
    start_cheat_caller_address(c, bob());
    d(c).testnet_advance_days(50);
    stop_cheat_caller_address(c);
    start_cheat_caller_address(c, alice());
    assert_err(
        sd(c).safe_transfer_from(alice(), bob(), T5_P1_S0.into(), 1, e.span()),
        'Badge trading closed',
    );

    // Post-Season (Day 50+): transfers frozen, 0 INK inscribe, swap works
    start_cheat_block_timestamp(c, end);
    assert_err(
        sd(c).safe_transfer_from(alice(), carol(), T5_P1_S0.into(), 1, e.span()),
        'Badge trading closed',
    );
    d(c).inscribe_slot(2, T5_P1_S0); // 0 INK even though balance is 0
    assert(ink_of(c, alice()) == 0, 'post-season inscribe free');
    assert_err(sd(c).swap_showcase_slots(1, 1), 'Cannot swap identical slots');
    assert_err(sd(c).swap_showcase_slots(0, 1), 'Invalid showcase slot id');
    assert_err(sd(c).swap_showcase_slots(1, 9), 'Invalid showcase slot id');
    d(c).swap_showcase_slots(1, 2); // occupied <-> occupied
    let g1 = d(c).get_player_snapshot(alice()).showcase;
    assert(g1.slot1.project == 1 && g1.slot2.project == 0, 'swapped 1<->2');
    d(c).swap_showcase_slots(1, 8); // occupied <-> empty
    let g2 = d(c).get_player_snapshot(alice()).showcase;
    assert(g2.slot1.tier == 0 && g2.slot8.project == 1, 'swapped 1<->8');

    // Minting locks further edits
    d(c).mint_showcase();
    assert_err(sd(c).inscribe_slot(3, T5_P1_S0), 'Showcase already minted');
    assert_err(sd(c).swap_showcase_slots(2, 3), 'Showcase already minted');

    // After Post-Season: carol cannot edit, can still mint
    stop_cheat_caller_address(c);
    seed_badge(c, carol(), T5_P0_S0, 1);
    start_cheat_block_timestamp(c, post_end);
    start_cheat_caller_address(c, carol());
    assert_err(sd(c).inscribe_slot(1, T5_P0_S0), 'Post-season ended');
    assert_err(sd(c).swap_showcase_slots(1, 2), 'Post-season ended');
    d(c).mint_showcase();
    assert(d(c).owner_of_showcase({ let f: felt252 = carol().into(); f.into() }) == carol(), 'late mint');
}

#[test]
fn info_sybil_funnel_calendar_wildcards_into_main_account() {
    // [INFO/MEDIUM] With M-01 sequential gating + early_ramp Day 6 T4 wildcard, sybils must now
    // check in across 6 distinct days (instead of 1) to funnel the transferable wildcard.
    let c = deploy_default();
    let main = carol();
    let e: Array<felt252> = array![];
    for i in 1..6_u32 {
        let sybil: ContractAddress = addr(0x5b11_0000 + i.into());
        let mut day: u8 = 1;
        while day <= 6 {
            set_day(c, day.into());
            start_cheat_caller_address(c, sybil);
            d(c).claim_daily_faucet();
            stop_cheat_caller_address(c);
            day += 1;
        }
        start_cheat_caller_address(c, sybil);
        d(c).claim_calendar_day(6); // early_ramp free T4 Wildcard
        d(c).safe_transfer_from(sybil, main, T4_WILD.into(), 1, e.span());
        stop_cheat_caller_address(c);
    }
    assert(bal(c, main, T4_WILD) == 5, '5 sybil wildcards funnelled');
}

// =====================================================================================
// F. Admin access control
// =====================================================================================

#[test]
#[feature("safe_dispatcher")]
fn adv_admin_setters_owner_only() {
    let c = deploy_default();
    let callers: Array<ContractAddress> = array![alice(), addr(0), addr(0x111112)];
    for who in callers.span() {
        start_cheat_caller_address(c, *who);
        assert_err(sd(c).set_eligibility_merkle_root(0x1), 'Only owner');
        assert_err(sd(c).set_starknet_eligibility_merkle_root(0x1), 'Only owner');
        stop_cheat_caller_address(c);
    }
    let (_, _, _, root) = d(c).get_season_info();
    assert(root == vec_evm_root(), 'root unchanged');
    start_cheat_caller_address(c, owner());
    d(c).set_eligibility_merkle_root(0x77);
    d(c).set_starknet_eligibility_merkle_root(0x88);
    let (_, _, _, root2) = d(c).get_season_info();
    assert(root2 == 0x77 && d(c).get_starknet_merkle_root() == 0x88, 'owner set');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_starter_reward_caps_zero_owner_and_two_step_ownership() {
    // [REGRESSION L-02] Zero owner / renderer rejected, invalid VRF pubkey rejected, starter rewards capped, two-step ownership handover.
    let (_, _, renderer) = deploy_stack_with_roots(0, 0);
    let class = declare("LootShowcase").unwrap().contract_class();
    let zero_calldata = array![0, SEASON_START.into(), 0, 0, VRF_PK_X, VRF_PK_Y, renderer.into()];
    assert(class.deploy(@zero_calldata).is_err(), 'zero owner accepted');
    let zero_renderer_calldata = array![
        owner().into(), SEASON_START.into(), 0, 0, VRF_PK_X, VRF_PK_Y, 0,
    ];
    assert(class.deploy(@zero_renderer_calldata).is_err(), 'zero renderer accepted');
    let bad_vrf_calldata = array![
        owner().into(), SEASON_START.into(), 0, 0, 0, 0, renderer.into(),
    ];
    assert(class.deploy(@bad_vrf_calldata).is_err(), 'zero vrf pk accepted');

    let c = deploy_default();
    assert(d(c).get_owner() == owner(), 'initial owner');
    assert(d(c).get_pending_owner() == addr(0), 'empty pending owner');
    assert(d(c).get_vrf_public_key() == (VRF_PK_X, VRF_PK_Y), 'initial vrf pk');

    // Starter reward caps enforced even with owner-published root
    let over_ink_leaf = compute_starknet_eligibility_leaf(owner(), 20000, 10001, 20, 20, 20);
    start_cheat_caller_address(c, owner());
    assert_err(sd(c).set_vrf_public_key(0, 0), 'Invalid VRF public key');
    assert_err(sd(c).set_vrf_public_key(1, 1), 'Invalid VRF public key');
    d(c).set_starknet_eligibility_merkle_root(over_ink_leaf);
    let e: Array<felt252> = array![];
    assert_err(
        sd(c).align_starknet_wallet(owner(), e.span(), 20000, 10001, 20, 20, 20, e.span()),
        'Starter reward exceeds cap',
    );
    assert_err(
        sd(c).align_starknet_wallet(owner(), e.span(), 20000, 10000, 21, 0, 0, e.span()),
        'Starter reward exceeds cap',
    );
    // Max-capped values succeed
    let capped_leaf = compute_starknet_eligibility_leaf(owner(), 20000, 10000, 20, 20, 20);
    d(c).set_starknet_eligibility_merkle_root(capped_leaf);
    d(c).align_starknet_wallet(owner(), e.span(), 20000, 10000, 20, 20, 20, e.span());
    assert(ink_of(c, owner()) == 10000, 'capped ink');

    // Two-step ownership transfer
    assert_err(sd(c).transfer_ownership(addr(0)), 'Invalid owner address');
    d(c).transfer_ownership(bob());
    assert(d(c).get_pending_owner() == bob(), 'pending owner set');
    assert(d(c).get_owner() == owner(), 'owner unchanged until accepted');
    stop_cheat_caller_address(c);

    start_cheat_caller_address(c, alice());
    assert_err(sd(c).accept_ownership(), 'Only pending owner');
    assert_err(sd(c).transfer_ownership(alice()), 'Only owner');
    assert_err(sd(c).set_vrf_public_key(VRF_PK_X, VRF_PK_Y), 'Only owner');
    stop_cheat_caller_address(c);

    start_cheat_caller_address(c, bob());
    d(c).accept_ownership();
    assert(d(c).get_owner() == bob(), 'new owner active');
    assert(d(c).get_pending_owner() == addr(0), 'pending cleared');
    assert_err(sd(c).accept_ownership(), 'Only pending owner');
}

// =====================================================================================
// G. ECVRF Commit-Reveal RNG Hardening (Regression H-02) & Bias Invariance
// =====================================================================================

#[test]
fn adv_pack_rng_independent_of_tx_hash_and_timestamp() {
    // [REGRESSION H-02] Two identical pack commits settled under completely different tx_hash
    // and block_timestamp produce the EXACT same VRF-derived pulls.
    let c1 = deploy_default();
    let c2 = deploy_default();
    seed_stash(c1, alice(), 0, 0, 1);
    seed_stash(c2, alice(), 0, 0, 1);
    cheat_chain_id(c1, 'SN_SEPOLIA', CheatSpan::Indefinite);
    cheat_chain_id(c2, 'SN_SEPOLIA', CheatSpan::Indefinite);

    start_cheat_caller_address(c1, alice());
    start_cheat_caller_address(c2, alice());
    start_cheat_transaction_hash(c1, 0x1111);
    start_cheat_transaction_hash(c2, 0x9999);
    start_cheat_block_timestamp(c1, SEASON_START + 100);
    start_cheat_block_timestamp(c2, SEASON_START + 5000);
    d(c1).commit_open_packs(PACK_DEGEN, 1, 7);
    d(c2).commit_open_packs(PACK_DEGEN, 1, 7);

    // Note: c1 and c2 are deployed at different addresses, so prove each commit's unique hash
    // and verify reveal outcome is invariant to reveal tx_hash & reveal timestamp.
    let m1 = pack_msg_hash(c1, alice(), 'SN_SEPOLIA');
    let m2 = pack_msg_hash(c2, alice(), 'SN_SEPOLIA');
    assert(m1 != m2, 'distinct contract domains');
    let proof1 = prove_vrf(VRF_SK, m1);
    let expected_entropy1 = verify_ecvrf_proof(VRF_PK_X, VRF_PK_Y, m1, proof1);
    let sk = expand_pack_skeletons(expected_entropy1, alice().into(), PACK_DEGEN, 0);

    start_cheat_transaction_hash(c1, 0xdeadbeef);
    start_cheat_block_timestamp(c1, SEASON_START + 9999);
    let actual = d(c1).reveal_open_packs(alice(), proof1);
    assert(actual.len() == 5, 'len');
    for i in 0..5_usize {
        assert(*actual.at(i) == resolve_skeleton_badge_id(*sk.at(i), PACK_DEGEN, 7), 'vrf pull');
    }
}

#[test]
fn adv_forge_rng_independent_of_tx_hash_and_timestamp() {
    // [REGRESSION H-02] Random Forge outcome depends strictly on ECVRF(commit), never tx_hash/ts.
    let c = deploy_default();
    cheat_chain_id(c, 'SN_SEPOLIA', CheatSpan::Indefinite);
    let a = encode_badge_id(5, 0, 2);
    let b = encode_badge_id(5, 1, 2);
    seed_badge(c, alice(), a, 2);
    seed_badge(c, alice(), b, 1);

    start_cheat_caller_address(c, alice());
    start_cheat_transaction_hash(c, 0xf0f0);
    d(c).commit_forge(array![(a, a, b)].span());
    assert(bal(c, alice(), a) == 0 && bal(c, alice(), b) == 0, 'inputs burned at commit');

    let m = forge_msg_hash(c, alice(), 'SN_SEPOLIA');
    let proof = prove_vrf(VRF_SK, m);
    let entropy = verify_ecvrf_proof(VRF_PK_X, VRF_PK_Y, m, proof);
    let expected = resolve_forge_recipe(a, a, b, entropy, alice().into(), 0).output_badge_id;

    start_cheat_transaction_hash(c, 0xaaaa);
    start_cheat_block_timestamp(c, SEASON_START + 7777);
    let out = d(c).reveal_forge(alice(), proof);
    assert(*out.at(0) == expected, 'forge matches vrf');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_revert_reroll_blocked_by_commit_reveal() {
    // [REGRESSION H-02] Player contract commits pack (immediately deducted), and reverting reveal
    // leaves the pack committed with the exact same immutable VRF proof/outcome.
    let c = deploy_default();
    cheat_chain_id(c, 'SN_SEPOLIA', CheatSpan::Indefinite);
    let class = declare("RerollPlayer").unwrap().contract_class();
    let (p, _) = class.deploy(@array![]).unwrap();
    let rp = IRerollPlayerDispatcher { contract_address: p };
    let safe = IRerollPlayerSafeDispatcher { contract_address: p };
    rp.prepare(c);
    rp.commit_pack();

    let snap_after_commit = d(c).get_player_snapshot(p);
    assert(snap_after_commit.pack_stash.explorer_packs == 0, 'pack locked on commit');
    assert(snap_after_commit.pack_stash.explorer_nonce == 1, 'nonce locked on commit');

    let proof = prove_vrf(VRF_SK, pack_msg_hash(c, p, 'SN_SEPOLIA'));
    // Asking for an impossible 5 rares reverts; changing tx_hash never changes the proof/outcome.
    start_cheat_transaction_hash(c, 0x111);
    assert_err(safe.reveal_or_revert(proof, 5), 'REROLL');
    start_cheat_transaction_hash(c, 0x222);
    assert_err(safe.reveal_or_revert(proof, 5), 'REROLL');
    // Pending commit is STILL intact until legitimately revealed (and anyone can settle it!)
    assert(d(c).get_pending_pack_commit(p).commit_id == 1, 'commit still pending');
    let settled = d(c).reveal_open_packs(p, proof);
    assert(settled.len() == 5, 'settled once');
    assert(d(c).get_pending_pack_commit(p).commit_id == 0, 'commit cleared');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_ecvrf_rejects_tampered_proofs_and_cross_domain_replays() {
    let c1 = deploy_default();
    let c2 = deploy_default();
    cheat_chain_id(c1, 'SN_SEPOLIA', CheatSpan::Indefinite);
    cheat_chain_id(c2, 'SN_SEPOLIA', CheatSpan::Indefinite);
    seed_stash(c1, alice(), 1, 0, 0);
    seed_stash(c1, bob(), 1, 0, 0);
    seed_stash(c2, alice(), 1, 0, 0);
    seed_badge(c1, alice(), T5_P0_S0, 2);
    seed_badge(c1, alice(), T5_P0_S1, 1);

    start_cheat_caller_address(c1, alice());
    d(c1).commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS);
    d(c1).commit_forge(array![(T5_P0_S0, T5_P0_S0, T5_P0_S1)].span());
    stop_cheat_caller_address(c1);

    start_cheat_caller_address(c1, bob());
    d(c1).commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS);
    stop_cheat_caller_address(c1);

    start_cheat_caller_address(c2, alice());
    d(c2).commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS);
    stop_cheat_caller_address(c2);

    let m_alice = pack_msg_hash(c1, alice(), 'SN_SEPOLIA');
    let good = prove_vrf(VRF_SK, m_alice);
    let wrong_sk = prove_vrf(VRF_SK_ALT, m_alice);
    let bob_proof = prove_vrf(VRF_SK, pack_msg_hash(c1, bob(), 'SN_SEPOLIA'));
    let c2_proof = prove_vrf(VRF_SK, pack_msg_hash(c2, alice(), 'SN_SEPOLIA'));
    let forge_proof = prove_vrf(VRF_SK, forge_msg_hash(c1, alice(), 'SN_SEPOLIA'));

    // Negated gamma
    let (neg_gx, neg_gy) = (good.gamma_x, -good.gamma_y);

    assert_err(
        sd(c1).reveal_open_packs(alice(), VrfProof { gamma_x: 0, gamma_y: 0, c: good.c, s: good.s }),
        'Invalid VRF gamma',
    );
    assert_err(
        sd(c1).reveal_open_packs(alice(), VrfProof { gamma_x: 1, gamma_y: 1, c: good.c, s: good.s }),
        'Invalid VRF gamma',
    );
    assert_err(
        sd(c1)
            .reveal_open_packs(
                alice(), VrfProof { gamma_x: neg_gx, gamma_y: neg_gy, c: good.c, s: good.s },
            ),
        'Invalid VRF proof',
    );
    assert_err(
        sd(c1)
            .reveal_open_packs(
                alice(), VrfProof { gamma_x: good.gamma_x, gamma_y: good.gamma_y, c: 0, s: good.s },
            ),
        'Invalid VRF challenge',
    );
    assert_err(
        sd(c1)
            .reveal_open_packs(
                alice(),
                VrfProof {
                    gamma_x: good.gamma_x,
                    gamma_y: good.gamma_y,
                    c: STARK_ORDER_U256.try_into().unwrap(),
                    s: good.s,
                },
            ),
        'Invalid VRF challenge',
    );
    assert_err(
        sd(c1)
            .reveal_open_packs(
                alice(), VrfProof { gamma_x: good.gamma_x, gamma_y: good.gamma_y, c: good.c, s: 0 },
            ),
        'Invalid VRF response',
    );
    assert_err(
        sd(c1)
            .reveal_open_packs(
                alice(),
                VrfProof {
                    gamma_x: good.gamma_x,
                    gamma_y: good.gamma_y,
                    c: good.c,
                    s: STARK_ORDER_U256.try_into().unwrap(),
                },
            ),
        'Invalid VRF response',
    );
    assert_err(sd(c1).reveal_open_packs(alice(), wrong_sk), 'Invalid VRF proof');
    assert_err(sd(c1).reveal_open_packs(alice(), bob_proof), 'Invalid VRF proof');
    assert_err(sd(c1).reveal_open_packs(alice(), c2_proof), 'Invalid VRF proof');
    assert_err(sd(c1).reveal_open_packs(alice(), forge_proof), 'Invalid VRF proof');
    assert_err(sd(c1).reveal_forge(alice(), good), 'Invalid VRF proof');

    // Cross-chain replay
    cheat_chain_id(c1, 'SN_MAIN', CheatSpan::TargetCalls(1));
    assert_err(sd(c1).reveal_open_packs(alice(), good), 'Invalid VRF proof');

    // Valid proofs succeed exactly once
    assert(d(c1).reveal_open_packs(alice(), good).len() == 5, 'alice pack ok');
    assert_err(sd(c1).reveal_open_packs(alice(), good), 'No pending pack commit');
    assert(d(c1).reveal_forge(alice(), forge_proof).len() == 1, 'alice forge ok');
    assert_err(sd(c1).reveal_forge(alice(), forge_proof), 'No pending forge commit');
}

#[test]
#[fuzzer(runs: 24, seed: 0xec7f)]
fn fuzz_ecvrf_prove_verify_and_tamper(msg_hash: felt252) {
    let proof = prove_vrf(VRF_SK, msg_hash);
    let out1 = verify_ecvrf_proof(VRF_PK_X, VRF_PK_Y, msg_hash, proof);
    let out2 = verify_ecvrf_proof(VRF_PK_X, VRF_PK_Y, msg_hash, proof);
    assert(out1 == out2, 'deterministic vrf output');
    let (alt_pk_x, alt_pk_y) = vrf_pk_for(VRF_SK_ALT);
    assert(alt_pk_x != VRF_PK_X || alt_pk_y != VRF_PK_Y, 'distinct key');
}

#[test]
#[fuzzer(runs: 128, seed: 0xc033)]
fn fuzz_pending_commit_packing_roundtrip(
    commit_id: u64, commit_block: u64, pack_type: u8, count: u32, bias: u8, base_nonce: u32,
    recipe_count: u8, forge_nonce: u64,
) {
    let pc = PendingPackCommit { commit_id, commit_block, pack_type, count, bias, base_nonce };
    assert(
        PendingPackCommitStorePacking::unpack(PendingPackCommitStorePacking::pack(pc)) == pc,
        'PendingPackCommit roundtrip',
    );
    let fc = PendingForgeCommit { commit_id, commit_block, recipe_count, base_nonce: forge_nonce };
    assert(
        PendingForgeCommitStorePacking::unpack(PendingForgeCommitStorePacking::pack(fc)) == fc,
        'PendingForgeCommit roundtrip',
    );
}

#[test]
#[feature("safe_dispatcher")]
fn adv_vrf_fallback_delay_and_block_hash_settlement() {
    let c = deploy_default();
    seed_stash(c, alice(), 1, 0, 0);
    seed_badge(c, alice(), T5_P0_S0, 2);
    seed_badge(c, alice(), T5_P0_S1, 1);

    start_cheat_block_number(c, 500);
    start_cheat_caller_address(c, alice());
    d(c).commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS);
    d(c).commit_forge(array![(T5_P0_S0, T5_P0_S0, T5_P0_S1)].span());
    stop_cheat_caller_address(c);

    // Block 500 + 99 = 599 -> too early
    start_cheat_block_number(c, 500 + VRF_FALLBACK_BLOCKS - 1);
    assert_err(sd(c).reveal_open_packs_fallback(alice()), 'Fallback delay not elapsed');
    assert_err(sd(c).reveal_forge_fallback(alice()), 'Fallback delay not elapsed');

    // Block 600 with unavailable (zero) block hash -> reverts
    start_cheat_block_number(c, 500 + VRF_FALLBACK_BLOCKS);
    start_cheat_block_hash(c, 501, 0);
    assert_err(sd(c).reveal_open_packs_fallback(alice()), 'Unavailable block hash');
    assert_err(sd(c).reveal_forge_fallback(alice()), 'Unavailable block hash');

    // Block 600 with valid hash -> permissionless settle by bob
    start_cheat_block_hash(c, 501, 0xabcdef1234);
    start_cheat_caller_address(c, bob());
    let pack_out = d(c).reveal_open_packs_fallback(alice());
    let forge_out = d(c).reveal_forge_fallback(alice());
    assert(pack_out.len() == 5, 'fallback pack len');
    assert(forge_out.len() == 1, 'fallback forge len');
    assert(bal(c, alice(), *forge_out.at(0)) >= 1, 'alice credited');
    assert_err(sd(c).reveal_open_packs_fallback(alice()), 'No pending pack commit');
    assert_err(sd(c).reveal_forge_fallback(alice()), 'No pending forge commit');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_commit_allowed_to_reveal_after_day_50_and_permissionless_reveal() {
    let c = deploy_default();
    cheat_chain_id(c, 'SN_SEPOLIA', CheatSpan::Indefinite);
    let end = SEASON_START + SEASON_DURATION_SECS;
    seed_stash(c, alice(), 1, 0, 0);
    seed_badge(c, alice(), T5_P0_S0, 2);
    seed_badge(c, alice(), T5_P0_S1, 1);

    start_cheat_block_timestamp(c, end - 1);
    start_cheat_caller_address(c, alice());
    d(c).commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS);
    d(c).commit_forge(array![(T5_P0_S0, T5_P0_S0, T5_P0_S1)].span());
    stop_cheat_caller_address(c);

    // Move past Day 50 freeze -> commits are STILL revealable by anyone, crediting alice
    start_cheat_block_timestamp(c, end + 100);
    let pp = prove_vrf(VRF_SK, pack_msg_hash(c, alice(), 'SN_SEPOLIA'));
    let fp = prove_vrf(VRF_SK, forge_msg_hash(c, alice(), 'SN_SEPOLIA'));
    start_cheat_caller_address(c, bob());
    assert(d(c).reveal_open_packs(alice(), pp).len() == 5, 'post-day50 pack reveal');
    let out = d(c).reveal_forge(alice(), fp);
    assert(bal(c, alice(), *out.at(0)) >= 1, 'post-day50 forge reveal');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_pending_commit_blocks_second_commit_and_vrf_key_rotation() {
    let c = deploy_default();
    cheat_chain_id(c, 'SN_SEPOLIA', CheatSpan::Indefinite);
    seed_stash(c, alice(), 2, 0, 0);
    seed_badge(c, alice(), T5_P0_S0, 4);
    seed_badge(c, alice(), T5_P0_S1, 2);

    start_cheat_caller_address(c, alice());
    d(c).commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS);
    assert_err(sd(c).commit_open_packs(PACK_EXPLORER, 1, NONE_BIAS), 'Pending pack commit exists');
    d(c).commit_forge(array![(T5_P0_S0, T5_P0_S0, T5_P0_S1)].span());
    assert_err(
        sd(c).commit_forge(array![(T5_P0_S0, T5_P0_S0, T5_P0_S1)].span()),
        'Pending forge commit exists',
    );
    stop_cheat_caller_address(c);

    // Rotate VRF key -> old proof fails, new key proof settles pending commit
    let (alt_x, alt_y) = vrf_pk_for(VRF_SK_ALT);
    start_cheat_caller_address(c, owner());
    d(c).set_vrf_public_key(alt_x, alt_y);
    stop_cheat_caller_address(c);

    let m = pack_msg_hash(c, alice(), 'SN_SEPOLIA');
    assert_err(sd(c).reveal_open_packs(alice(), prove_vrf(VRF_SK, m)), 'Invalid VRF proof');
    assert(d(c).reveal_open_packs(alice(), prove_vrf(VRF_SK_ALT, m)).len() == 5, 'rotated settle');
}

#[test]
fn adv_onchain_bias_invariance_same_commit_domain() {
    // Same entropy + player + pack_type + nonce: changing Degen bias never alters tiers or wildcards.
    let c = deploy_default();
    cheat_chain_id(c, 'SN_SEPOLIA', CheatSpan::Indefinite);
    seed_stash(c, alice(), 0, 0, 20);
    start_cheat_caller_address(c, alice());
    d(c).commit_open_packs(PACK_DEGEN, 20, 3);
    let m = pack_msg_hash(c, alice(), 'SN_SEPOLIA');
    let proof = prove_vrf(VRF_SK, m);
    let entropy = verify_ecvrf_proof(VRF_PK_X, VRF_PK_Y, m, proof);
    let a = d(c).reveal_open_packs(alice(), proof);
    assert(a.len() == 100, 'len');
    let mut p: u32 = 0;
    while p < 20 {
        let sk = expand_pack_skeletons(entropy, alice().into(), PACK_DEGEN, p);
        for s in 0..5_usize {
            let idx = p.into() * 5 + s;
            let alt = resolve_skeleton_badge_id(*sk.at(s), PACK_DEGEN, 11);
            let (ta, _, _) = decode_badge_id(*a.at(idx));
            let (tb, _, _) = decode_badge_id(alt);
            assert(ta == tb, 'tier drift');
            assert(is_wildcard_id(*a.at(idx)) == is_wildcard_id(alt), 'wildcard drift');
        }
        p += 1;
    }
}

#[test]
#[fuzzer(runs: 128, seed: 0xb1a5)]
fn fuzz_gacha_bias_never_changes_skeleton(
    entropy: felt252, player: felt252, nonce: u32, pack_sel: u8, bias_a: u8, bias_b: u8,
) {
    let pack_type = pack_sel % 3;
    let (ba, bb) = if pack_type == PACK_EXPLORER {
        (bias_a % 4, bias_b % 4)
    } else {
        (bias_a % 16, bias_b % 16)
    };
    let sk = expand_pack_skeletons(entropy, player, pack_type, nonce);
    for i in 0..5_usize {
        let s = *sk.at(i);
        let ia = resolve_skeleton_badge_id(s, pack_type, ba);
        let ib = resolve_skeleton_badge_id(s, pack_type, bb);
        let inone = resolve_skeleton_badge_id(s, pack_type, NONE_BIAS);
        let (ta, pa, sa) = decode_badge_id(ia);
        let (tb, _, _) = decode_badge_id(ib);
        let (tn, _, _) = decode_badge_id(inone);
        assert(ta == tb && tb == tn, 'bias changed tier');
        assert(is_wildcard_id(ia) == is_wildcard_id(ib), 'bias changed wildcard');
        assert(ta >= 2, 'T1 dropped from pack');
        if pack_type == PACK_EXPLORER {
            assert(ta >= 4, 'explorer tier range');
        }
        if !s.is_wildcard && s.bias_hit {
            if pack_type == PACK_DEGEN || pack_type == PACK_ADVENTURER {
                assert(pa == ba, 'proj bias hit');
            } else if pack_type == PACK_EXPLORER {
                assert(sa == ba, 'explorer bias hit');
            }
        }
        if !s.is_wildcard && !s.bias_hit
            && (pack_type == PACK_DEGEN || pack_type == PACK_ADVENTURER) {
            assert(pa != ba, 'bias miss leaked bias');
        }
    }
}

#[test]
#[fuzzer(runs: 128, seed: 0xf09e)]
fn fuzz_forge_valid_recipes_respect_inheritance(
    entropy: felt252, tier_sel: u8, recipe_sel: u8, pa: u8, pb: u8, s1: u8, s2: u8, s3: u8, pos: u8,
) {
    let tier = 2 + tier_sel % 4;
    let p = pa % 16;
    let recipe = recipe_sel % 3;
    let (x1, x2, x3) = (s1 % 4, s2 % 4, s3 % 4);
    let (b1, b2, b3) = if recipe == 0 {
        (encode_badge_id(tier, p, x1), encode_badge_id(tier, p, x2), encode_badge_id(tier, p, x3))
    } else if recipe == 1 {
        let wc = encode_badge_id(tier, WILDCARD_PROJECT, WILDCARD_SHAPE);
        let r1 = encode_badge_id(tier, p, x1);
        let r2 = encode_badge_id(tier, p, x2);
        let k = pos % 3;
        if k == 0 {
            (wc, r1, r2)
        } else if k == 1 {
            (r1, wc, r2)
        } else {
            (r1, r2, wc)
        }
    } else {
        let q = (p + 1 + pb % 15) % 16;
        let maj = encode_badge_id(tier, p, x1);
        let min = encode_badge_id(tier, q, x1);
        let k = pos % 3;
        if k == 0 {
            (min, maj, maj)
        } else if k == 1 {
            (maj, min, maj)
        } else {
            (maj, maj, min)
        }
    };
    let val = validate_forge_recipe(b1, b2, b3);
    let res = resolve_forge_recipe(b1, b2, b3, entropy, 0x1, 0);
    let (to, po, so) = decode_badge_id(res.output_badge_id);
    assert(to == tier - 1 && res.target_tier == tier - 1 && val.target_tier == tier - 1, 'target tier');
    assert(res.ink_cost == get_forge_cost(tier) && val.ink_cost == get_forge_cost(tier), 'cost');
    if val.is_deterministic {
        assert(res.output_badge_id == val.deterministic_output_id, 'det mismatch');
    }
    assert(!is_wildcard_id(res.output_badge_id), 'forge minted wildcard');
    if recipe == 0 {
        assert(po == p && (so == x1 || so == x2 || so == x3), 'recipe1 inheritance');
    } else if recipe == 1 {
        assert(po == p && (so == x1 || so == x2), 'recipe2 inheritance');
    } else {
        let q = (p + 1 + pb % 15) % 16;
        assert(so == x1 && (po == p || po == q), 'recipe3 inheritance');
    }
}

#[test]
#[fuzzer(runs: 64, seed: 0xb0b)]
#[feature("safe_dispatcher")]
fn fuzz_buy_packs_conservation(pack_type: u8, count: u32, raw_ink: u64) {
    let c = deploy_default();
    let ink = raw_ink % 20_000;
    let pt = pack_type % 5; // include 2 invalid types
    let cnt = count % 24;
    seed_ink(c, alice(), ink);
    let stash_before = raw(c, stash_slot(alice()));
    start_cheat_caller_address(c, alice());
    let res = sd(c).buy_packs(pt, cnt);
    let valid_shape = pt < 3 && cnt >= 1 && cnt <= 20;
    let cost: u64 = if pt < 3 {
        get_pack_cost(pt) * cnt.into()
    } else {
        0
    };
    match res {
        Result::Ok(_) => {
            assert(valid_shape && ink >= cost, 'unexpected success');
            assert(ink_of(c, alice()) == ink - cost, 'ink conservation');
            let s = d(c).get_player_snapshot(alice()).pack_stash;
            let got = s.explorer_packs + s.adventurer_packs + s.degen_packs;
            assert(got == cnt, 'pack conservation');
        },
        Result::Err(_) => {
            assert(!(valid_shape && ink >= cost), 'unexpected revert');
            assert(ink_of(c, alice()) == ink, 'ink leaked');
            assert(raw(c, stash_slot(alice())) == stash_before, 'stash leaked');
        },
    }
}

#[test]
#[fuzzer(runs: 64, seed: 0x0b1a)]
#[feature("safe_dispatcher")]
fn fuzz_commit_open_packs_type_bias_validation(pack_type: u8, bias: u8) {
    let c = deploy_default();
    seed_stash(c, alice(), 1, 1, 1);
    let before = raw(c, stash_slot(alice()));
    start_cheat_caller_address(c, alice());
    let res = sd(c).commit_open_packs(pack_type, 1, bias);
    let ok = pack_type < 3
        && (bias == NONE_BIAS
            || (pack_type == PACK_EXPLORER && bias < 4)
            || (pack_type == PACK_DEGEN && bias < 16));
    match res {
        Result::Ok(_) => {
            assert(ok, 'unexpected success');
            let chain_id = starknet::get_tx_info().unbox().chain_id;
            let ids = d(c).reveal_open_packs(alice(), prove_vrf(VRF_SK, pack_msg_hash(c, alice(), chain_id)));
            assert(ids.len() == 5, 'five pulls');
            for id in ids.span() {
                assert(*id < 325 && *id >= 64, 'invalid / T1 pull');
            }
        },
        Result::Err(_) => {
            assert(!ok, 'unexpected revert');
            assert(raw(c, stash_slot(alice())) == before, 'stash leaked');
        },
    }
}

// =====================================================================================
// H. Marketplace Compliance (L-03): SRC-5, Batch Transfers, Receiver Checks & Renderer Freeze
// =====================================================================================

#[starknet::interface]
pub trait IMockReceiverAdmin<T> {
    fn configure_receiver(
        ref self: T,
        mode: u8, // 0 = good receiver, 1 = SRC6-only account, 2 = bad contract, 3 = reenter ERC1155, 4 = reenter ERC721
        target: ContractAddress,
    );
}

#[starknet::contract]
mod MockMarketplaceReceiver {
    use loot_showcase::loot_showcase::{ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait};
    use loot_showcase::showcase_nft::{IShowcaseNFTDispatcher, IShowcaseNFTDispatcherTrait};
    use loot_showcase::standards::{
        IERC1155_RECEIVER_ID, IERC721_RECEIVER_ID, ISRC5_ID, ISRC6_ID,
    };
    use starknet::ContractAddress;
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};
    use super::IMockReceiverAdmin;

    #[storage]
    struct Storage {
        mode: u8,
        target: ContractAddress,
    }

    #[abi(embed_v0)]
    impl AdminImpl of IMockReceiverAdmin<ContractState> {
        fn configure_receiver(ref self: ContractState, mode: u8, target: ContractAddress) {
            self.mode.write(mode);
            self.target.write(target);
        }
    }

    #[abi(embed_v0)]
    impl Src5Impl of loot_showcase::standards::ISRC5<ContractState> {
        fn supports_interface(self: @ContractState, interface_id: felt252) -> bool {
            let m = self.mode.read();
            if interface_id == ISRC5_ID {
                return true;
            }
            if m == 1 {
                return interface_id == ISRC6_ID;
            }
            if m == 2 {
                return false;
            }
            interface_id == IERC1155_RECEIVER_ID || interface_id == IERC721_RECEIVER_ID
        }
    }

    #[abi(embed_v0)]
    impl Recv1155Impl of loot_showcase::standards::IERC1155Receiver<ContractState> {
        fn on_erc1155_received(
            ref self: ContractState,
            operator: ContractAddress,
            from: ContractAddress,
            token_id: u256,
            value: u256,
            data: Span<felt252>,
        ) -> felt252 {
            let _ = (operator, from, data);
            if self.mode.read() == 3 {
                ILootShowcaseDispatcher { contract_address: self.target.read() }
                    .safe_transfer_from(
                        starknet::get_contract_address(), from, token_id, value, array![].span(),
                    );
            }
            IERC1155_RECEIVER_ID
        }

        fn on_erc1155_batch_received(
            ref self: ContractState,
            operator: ContractAddress,
            from: ContractAddress,
            token_ids: Span<u256>,
            values: Span<u256>,
            data: Span<felt252>,
        ) -> felt252 {
            let _ = (operator, from, token_ids, values, data);
            IERC1155_RECEIVER_ID
        }
    }

    #[abi(embed_v0)]
    impl Recv721Impl of loot_showcase::standards::IERC721Receiver<ContractState> {
        fn on_erc721_received(
            ref self: ContractState,
            operator: ContractAddress,
            from: ContractAddress,
            token_id: u256,
            data: Span<felt252>,
        ) -> felt252 {
            let _ = (operator, data);
            if self.mode.read() == 4 {
                IShowcaseNFTDispatcher { contract_address: self.target.read() }
                    .transfer_from(starknet::get_contract_address(), from, token_id);
            }
            IERC721_RECEIVER_ID
        }
    }
}

#[test]
#[feature("safe_dispatcher")]
fn adv_src5_and_erc1155_erc721_marketplace_compliance() {
    let (c, nft, renderer) = deploy_stack_with_roots(0, 0);
    // SRC-5 verification
    assert(d(c).supports_interface(ISRC5_ID), 'game src5');
    assert(d(c).supports_interface(IERC1155_ID), 'game erc1155');
    assert(d(c).supports_interface(IERC1155_METADATA_URI_ID), 'game erc1155 uri');
    assert(!d(c).supports_interface(IERC721_ID), 'game not erc721');
    assert(!d(c).supports_interface(0x1234), 'game bogus id');

    assert(nft_d(nft).supports_interface(ISRC5_ID), 'nft src5');
    assert(nft_d(nft).supports_interface(IERC721_ID), 'nft erc721');
    assert(nft_d(nft).supports_interface(IERC721_METADATA_ID), 'nft erc721 meta');
    assert(!nft_d(nft).supports_interface(IERC1155_ID), 'nft not erc1155');
    assert(!nft_d(nft).supports_interface(0x1234), 'nft bogus id');

    // ShowcaseNFT mint_from_game strictly locked to game contract
    start_cheat_caller_address(nft, alice());
    assert_err(nft_sd(nft).mint_from_game(alice(), 1), 'Only game contract');
    stop_cheat_caller_address(nft);

    // set_showcase_nft is write-once and owner-only
    start_cheat_caller_address(c, alice());
    assert_err(sd(c).set_showcase_nft(alice()), 'Only owner');
    assert_err(sd(c).set_svg_renderer(alice()), 'Only owner');
    assert_err(sd(c).freeze_svg_renderer(), 'Only owner');
    stop_cheat_caller_address(c);
    start_cheat_caller_address(c, owner());
    assert_err(sd(c).set_showcase_nft(bob()), 'Showcase NFT already set');
    assert_err(sd(c).set_svg_renderer(addr(0)), 'Invalid renderer address');
    d(c).set_svg_renderer(renderer);
    assert(!d(c).is_svg_renderer_frozen(), 'not frozen yet');
    d(c).freeze_svg_renderer();
    assert(d(c).is_svg_renderer_frozen(), 'frozen');
    assert_err(sd(c).set_svg_renderer(renderer), 'Renderer permanently frozen');
    assert_err(sd(c).freeze_svg_renderer(), 'Renderer permanently frozen');
    stop_cheat_caller_address(c);

    // ERC-1155 safe_batch_transfer_from bounds, atomicity & camelCase parity
    seed_badge(c, alice(), T5_P0_S0, 4);
    seed_badge(c, alice(), T5_P1_S0, 2);
    let e: Array<felt252> = array![];
    start_cheat_caller_address(c, alice());
    assert_err(
        sd(c)
            .safe_batch_transfer_from(
                alice(), bob(), array![T5_P0_S0.into()].span(), array![].span(), e.span(),
            ),
        'Length mismatch',
    );
    assert_err(
        sd(c)
            .safe_batch_transfer_from(
                alice(),
                bob(),
                array![T5_P0_S0.into(), T5_P1_S0.into()].span(),
                array![1, 3].span(),
                e.span(),
            ),
        'Insufficient badge balance',
    );
    assert(bal(c, alice(), T5_P0_S0) == 4 && bal(c, bob(), T5_P0_S0) == 0, 'batch atomic');

    d(c)
        .safeBatchTransferFrom(
            alice(),
            bob(),
            array![T5_P0_S0.into(), T5_P1_S0.into()].span(),
            array![2, 1].span(),
            e.span(),
        );
    let batch_bals = d(c)
        .balanceOfBatch(
            array![bob(), bob()].span(), array![T5_P0_S0.into(), T5_P1_S0.into()].span(),
        );
    assert(*batch_bals.at(0) == 2 && *batch_bals.at(1) == 1, 'batch bals');
    assert(d(c).balanceOf(alice(), T5_P0_S0.into()) == 2, 'alice remaining');
}

#[test]
#[feature("safe_dispatcher")]
fn adv_erc1155_and_erc721_receiver_checks_and_reentrancy() {
    let (c, nft, _) = deploy_stack_with_roots(0, 0);
    let rcls = declare("MockMarketplaceReceiver").unwrap().contract_class();
    let (recv, _) = rcls.deploy(@array![]).unwrap();
    let radmin = IMockReceiverAdminDispatcher { contract_address: recv };

    seed_badge(c, alice(), T5_P0_S0, 5);
    let e: Array<felt252> = array![];

    // Mode 0: Good ERC1155/ERC721 receiver succeeds
    radmin.configure_receiver(0, c);
    start_cheat_caller_address(c, alice());
    d(c).safe_transfer_from(alice(), recv, T5_P0_S0.into(), 1, e.span());
    d(c)
        .safe_batch_transfer_from(
            alice(), recv, array![T5_P0_S0.into()].span(), array![1].span(), e.span(),
        );

    // Mode 1: SRC6 smart account without receiver interface succeeds
    radmin.configure_receiver(1, c);
    d(c).safe_transfer_from(alice(), recv, T5_P0_S0.into(), 1, e.span());

    // Mode 2: Non-receiver / non-SRC6 contract reverts
    radmin.configure_receiver(2, c);
    assert_err(
        sd(c).safe_transfer_from(alice(), recv, T5_P0_S0.into(), 1, e.span()),
        'ERC1155: invalid receiver',
    );
    assert_err(
        sd(c)
            .safe_batch_transfer_from(
                alice(), recv, array![T5_P0_S0.into()].span(), array![1].span(), e.span(),
            ),
        'ERC1155: invalid receiver',
    );

    // Mode 3: Reentrant ERC1155 receiver blocked by ReentrancyGuard
    radmin.configure_receiver(3, c);
    assert_err_any(sd(c).safe_transfer_from(alice(), recv, T5_P0_S0.into(), 1, e.span()));

    // Mint ShowcaseNFT on Day 50 and test ERC-721 receiver checks & reentrancy
    let end = SEASON_START + SEASON_DURATION_SECS;
    start_cheat_block_timestamp(c, end);
    d(c).mint_showcase();
    stop_cheat_caller_address(c);
    let token: u256 = {
        let f: felt252 = alice().into();
        f.into()
    };

    start_cheat_caller_address(nft, alice());
    radmin.configure_receiver(2, nft);
    assert_err(
        nft_sd(nft).safe_transfer_from(alice(), recv, token, e.span()), 'ERC721: invalid receiver',
    );
    radmin.configure_receiver(4, nft);
    assert_err_any(nft_sd(nft).safe_transfer_from(alice(), recv, token, e.span()));
    radmin.configure_receiver(0, nft);
    nft_d(nft).safe_transfer_from(alice(), recv, token, e.span());
    assert(nft_d(nft).owner_of(token) == recv, 'good erc721 receiver');
}

#[test]
#[fuzzer(runs: 128, seed: 0x3e41)]
fn fuzz_merkle_proof_tamper_detection(mult: u16, ink: u64, sibling: felt252, flip: felt252) {
    let evm = vec_evm();
    let leaf = compute_eligibility_leaf(evm, mult, ink, 1, 2, 3);
    let root = sorted_pair(leaf, sibling);
    let proof = array![sibling];
    assert(verify_poseidon_merkle_proof(leaf, proof.span(), root), 'valid proof');
    if flip != 0 {
        let bad = array![sibling + flip];
        assert(!verify_poseidon_merkle_proof(leaf, bad.span(), root), 'tampered sibling');
        assert(!verify_poseidon_merkle_proof(leaf + flip, proof.span(), root), 'tampered leaf');
    }
    let other = compute_eligibility_leaf(evm, mult, ink + 1, 1, 2, 3);
    assert(!verify_poseidon_merkle_proof(other, proof.span(), root), 'tampered starter ink');
}
