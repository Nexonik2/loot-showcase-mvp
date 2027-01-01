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
use loot_showcase::base64::encode_base64;
use loot_showcase::gacha::{expand_pack_skeletons, resolve_skeleton_badge_id, validate_pack_bias};
use loot_showcase::loot_showcase::{ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait};
use loot_showcase::showcase_nft::{IShowcaseNFTDispatcher, IShowcaseNFTDispatcherTrait};
use loot_showcase::standards::{
    IERC1155_ID, IERC1155_METADATA_URI_ID, IERC721_ID, IERC721_METADATA_ID, ISRC5_ID,
};
use loot_showcase::svg_renderer::{
    IShowcaseSvgRendererDispatcher, IShowcaseSvgRendererDispatcherTrait,
};
use loot_showcase::synergy::{calculate_claimable_yield, set_showcase_slot};
use loot_showcase::types::{
    NONE_BIAS, NUM_BADGE_IDS, PACK_ADVENTURER, PACK_DEGEN, PACK_EXPLORER, PackStash,
    PackStashStorePacking, PlayerState, PlayerStateStorePacking, SEASON_DURATION_SECS,
    SECONDS_PER_DAY, ShowcaseGridStorePacking, ShowcaseSlot, WILDCARD_PROJECT, WILDCARD_SHAPE,
    combine_holder_mult_bps, compute_effective_faucet_holder_bps, decode_badge_id,
    empty_showcase_grid, encode_badge_id, is_wildcard_id,
};
use loot_showcase::vrf::{
    STARK_ORDER_U256, VRF_KIND_FORGE, VRF_KIND_PACK, VrfProof, compute_dleq_challenge,
    compute_forge_payload_hash, compute_pack_payload_hash, compute_vrf_input_hash, hash_to_curve,
    verify_ecvrf_proof,
};
use snforge_std::signature::secp256k1_curve::{
    Secp256k1CurveKeyPairImpl, Secp256k1CurveSignerImpl,
};
use snforge_std::signature::SignerTrait;
use snforge_std::{
    CheatSpan, ContractClassTrait, DeclareResultTrait, cheat_block_timestamp, cheat_caller_address,
    declare,
};
use starknet::ContractAddress;
use starknet::eth_address::EthAddress;
use starknet::eth_signature::is_eth_signature_valid;
use starknet::secp256_trait::Signature;

const SEASON_START: u64 = 1_700_000_000;
const TEST_VRF_SK: felt252 = 0x123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdf0;
const TEST_VRF_PK_X: felt252 = 0x55250c2e64771e60858b018ae0d8b98a324e2206bf597c9b3bc98cc0197dfbe;
const TEST_VRF_PK_Y: felt252 = 0x64ba606acd0aea10780508b5890d561ec8269498ae667a11d6358cf77d9406d;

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

fn prove_vrf_test(sk: felt252, msg_hash: felt252) -> VrfProof {
    let g_pt = EcPointTrait::new_nz(stark_curve::GEN_X, stark_curve::GEN_Y).unwrap();
    let mut pk_state = EcStateTrait::init();
    pk_state.add_mul(sk, g_pt);
    let (pk_x, pk_y) = pk_state.finalize_nz().unwrap().coordinates();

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

fn open_packs_vrf(
    dispatcher: ILootShowcaseDispatcher,
    player: ContractAddress,
    pack_type: u8,
    count: u32,
    bias: u8,
) -> Array<u16> {
    cheat_caller_address(dispatcher.contract_address, player, CheatSpan::TargetCalls(1));
    dispatcher.commit_open_packs(pack_type, count, bias);
    let commit = dispatcher.get_pending_pack_commit(player);
    let payload_hash = compute_pack_payload_hash(
        commit.pack_type, commit.count, commit.bias, commit.base_nonce,
    );
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let msg_hash = compute_vrf_input_hash(
        dispatcher.contract_address,
        chain_id,
        player,
        VRF_KIND_PACK,
        commit.commit_id,
        commit.commit_block,
        payload_hash,
    );
    let proof = prove_vrf_test(TEST_VRF_SK, msg_hash);
    dispatcher.reveal_open_packs(player, proof)
}

fn forge_batch_vrf(
    dispatcher: ILootShowcaseDispatcher,
    player: ContractAddress,
    recipes: Span<(u16, u16, u16)>,
) -> Array<u16> {
    cheat_caller_address(dispatcher.contract_address, player, CheatSpan::TargetCalls(1));
    dispatcher.commit_forge(recipes);
    let (commit, stored_recipes) = dispatcher.get_pending_forge_commit(player);
    let payload_hash = compute_forge_payload_hash(commit.base_nonce, stored_recipes.span());
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let msg_hash = compute_vrf_input_hash(
        dispatcher.contract_address,
        chain_id,
        player,
        VRF_KIND_FORGE,
        commit.commit_id,
        commit.commit_block,
        payload_hash,
    );
    let proof = prove_vrf_test(TEST_VRF_SK, msg_hash);
    dispatcher.reveal_forge(player, proof)
}

fn owner_addr() -> ContractAddress {
    0x111111.try_into().unwrap()
}

fn player_a() -> ContractAddress {
    0x123456.try_into().unwrap()
}

fn player_b() -> ContractAddress {
    0x654321.try_into().unwrap()
}

fn test_evm_addr() -> EthAddress {
    let val: felt252 = 0xfcad0b19bb29d4674531d6f115237e16afce377c;
    val.try_into().unwrap()
}

#[starknet::interface]
trait IMockSrc6Admin<TContractState> {
    fn set_expected(ref self: TContractState, expected_hash: felt252, expected_sig0: felt252);
}

#[starknet::contract]
mod MockSrc6Account {
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};
    use super::{IMockSrc6Admin, ISRC6};

    #[storage]
    struct Storage {
        expected_hash: felt252,
        expected_sig0: felt252,
    }

    #[abi(embed_v0)]
    impl MockSrc6AdminImpl of IMockSrc6Admin<ContractState> {
        fn set_expected(ref self: ContractState, expected_hash: felt252, expected_sig0: felt252) {
            self.expected_hash.write(expected_hash);
            self.expected_sig0.write(expected_sig0);
        }
    }

    #[abi(embed_v0)]
    impl MockSrc6Impl of ISRC6<ContractState> {
        fn is_valid_signature(
            self: @ContractState, hash: felt252, signature: Array<felt252>,
        ) -> felt252 {
            if signature.len() > 0
                && hash == self.expected_hash.read()
                && *signature.at(0) == self.expected_sig0.read() {
                starknet::VALIDATED
            } else {
                0
            }
        }
    }
}

fn sorted_pair_root(leaf: felt252, sibling: felt252) -> felt252 {
    let l_u256: u256 = leaf.into();
    let s_u256: u256 = sibling.into();
    if l_u256 <= s_u256 {
        poseidon_hash_span(array![leaf, sibling].span())
    } else {
        poseidon_hash_span(array![sibling, leaf].span())
    }
}

fn test_merkle_root() -> felt252 {
    // 2-leaf Merkle tree: leaf0 = aligned whale (2.0x cap, 600 INK, 1/1/1 packs), leaf1 = dummy sibling
    let leaf0 = compute_eligibility_leaf(test_evm_addr(), 20000, 600, 1, 1, 1);
    sorted_pair_root(leaf0, 0x999999)
}

fn unlock_checkins(dispatcher: ILootShowcaseDispatcher, player: ContractAddress, count: u8) {
    let mut i: u8 = 0;
    while i < count {
        cheat_block_timestamp(
            dispatcher.contract_address,
            SEASON_START + i.into() * SECONDS_PER_DAY + 100,
            CheatSpan::Indefinite,
        );
        cheat_caller_address(dispatcher.contract_address, player, CheatSpan::TargetCalls(1));
        dispatcher.claim_daily_faucet();
        i += 1;
    }
}

fn deploy_full_stack(
    evm_root: felt252, sn_root: felt252,
) -> (ILootShowcaseDispatcher, IShowcaseNFTDispatcher, IShowcaseSvgRendererDispatcher) {
    let renderer_cls = declare("ShowcaseSvgRenderer").unwrap().contract_class();
    let (renderer_addr, _) = renderer_cls.deploy(@array![]).unwrap();

    let game_cls = declare("LootShowcase").unwrap().contract_class();
    let calldata: Array<felt252> = array![
        owner_addr().into(),
        SEASON_START.into(),
        evm_root,
        sn_root,
        TEST_VRF_PK_X,
        TEST_VRF_PK_Y,
        renderer_addr.into(),
    ];
    let (game_addr, _) = game_cls.deploy(@calldata).unwrap();
    cheat_block_timestamp(game_addr, SEASON_START + 100, CheatSpan::Indefinite);

    let nft_cls = declare("ShowcaseNFT").unwrap().contract_class();
    let (nft_addr, _) = nft_cls.deploy(@array![game_addr.into()]).unwrap();

    let game = ILootShowcaseDispatcher { contract_address: game_addr };
    cheat_caller_address(game_addr, owner_addr(), CheatSpan::TargetCalls(1));
    game.set_showcase_nft(nft_addr);

    (
        game,
        IShowcaseNFTDispatcher { contract_address: nft_addr },
        IShowcaseSvgRendererDispatcher { contract_address: renderer_addr },
    )
}

fn deploy_showcase_with_roots(evm_root: felt252, sn_root: felt252) -> ILootShowcaseDispatcher {
    let (game, _, _) = deploy_full_stack(evm_root, sn_root);
    game
}

fn deploy_showcase(root: felt252) -> ILootShowcaseDispatcher {
    deploy_showcase_with_roots(root, 0)
}

fn deploy_mock_src6() -> (ContractAddress, IMockSrc6AdminDispatcher) {
    let contract = declare("MockSrc6Account").unwrap().contract_class();
    let (contract_address, _) = contract.deploy(@array![]).unwrap();
    (contract_address, IMockSrc6AdminDispatcher { contract_address })
}

const WHALE_PRIV_KEY: u256 = 0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef;
const SECP_N: u256 = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;

fn sign_whale_eip191(
    player: ContractAddress, contract: ContractAddress, chain_id: felt252,
) -> (u256, u256, bool) {
    let kp = Secp256k1CurveKeyPairImpl::from_secret_key(WHALE_PRIV_KEY);
    let msg_hash = compute_alignment_msg_hash(player, contract, chain_id);
    let (r, s0) = kp.sign(msg_hash).unwrap();
    let s = if s0 > SECP_N / 2 {
        SECP_N - s0
    } else {
        s0
    };
    let y_parity = !is_eth_signature_valid(msg_hash, Signature { r, s, y_parity: false }, test_evm_addr())
        .is_ok();
    (r, s, y_parity)
}

fn align_test_whale(dispatcher: ILootShowcaseDispatcher) {
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let (sig_r, sig_s, y_parity) = sign_whale_eip191(
        player_a(), dispatcher.contract_address, chain_id,
    );
    let proof: Array<felt252> = array![0x999999];
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.align_evm_wallet(
        test_evm_addr(), sig_r, sig_s, y_parity, 20000, 600, 1, 1, 1, proof.span(),
    );
}

#[test]
fn test_bit_packing_and_badge_ids_roundtrip() {
    let mut id: u16 = 0;
    while id < NUM_BADGE_IDS {
        let (tier, proj, shape) = decode_badge_id(id);
        let re_encoded = encode_badge_id(tier, proj, shape);
        assert!(re_encoded == id, "Badge ID roundtrip failed");
        if id >= 320 {
            assert!(is_wildcard_id(id), "Expected wildcard");
        } else {
            assert!(!is_wildcard_id(id), "Expected regular");
        }
        id += 1;
    }

    let state = PlayerState {
        ink_balance: 987_654_321,
        last_claim_day: 39,
        current_streak: 6,
        holder_mult_bps: 20000,
        calendar_boost_pct: 25,
        first_claim_day: 15,
        total_checkins: 22,
        calendar_claimed_mask: 0xab_cdef_1234,
        shiny: true,
        aligned: true,
        showcase_minted: true,
        starknet_aligned: true,
    };
    let packed_state = PlayerStateStorePacking::pack(state);
    let unpacked_state = PlayerStateStorePacking::unpack(packed_state);
    assert!(unpacked_state == state, "PlayerState packing mismatch");

    let mut grid = empty_showcase_grid();
    grid = set_showcase_slot(grid, 1, ShowcaseSlot { tier: 1, project: 0, shape: 0 });
    grid = set_showcase_slot(grid, 4, ShowcaseSlot { tier: 3, project: 15, shape: 3 });
    grid = set_showcase_slot(grid, 8, ShowcaseSlot { tier: 5, project: 9, shape: 2 });
    let packed_grid = ShowcaseGridStorePacking::pack(grid);
    let unpacked_grid = ShowcaseGridStorePacking::unpack(packed_grid);
    assert!(unpacked_grid == grid, "ShowcaseGrid packing mismatch");

    let stash = PackStash {
        explorer_packs: 12,
        adventurer_packs: 5,
        degen_packs: 3,
        explorer_nonce: 42,
        adventurer_nonce: 17,
        degen_nonce: 9,
    };
    let packed_stash = PackStashStorePacking::pack(stash);
    let unpacked_stash = PackStashStorePacking::unpack(packed_stash);
    assert!(unpacked_stash == stash, "PackStash packing mismatch");
}

#[test]
fn test_faucet_streak_rollover_and_holder_multiplier() {
    let dispatcher = deploy_showcase(test_merkle_root());
    // Player B is unaligned (1.0x holder multiplier = 10000 bps), BASE_FAUCET_INK = 300
    let mut d: u64 = 0;
    let expected_unaligned: Array<u64> = array![330, 360, 390, 420, 450, 480, 480, 330];
    while d < 8 {
        cheat_block_timestamp(
            dispatcher.contract_address,
            SEASON_START + d * SECONDS_PER_DAY + 100,
            CheatSpan::Indefinite,
        );
        cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
        let claimed = dispatcher.claim_daily_faucet();
        let exp = *expected_unaligned.at(d.try_into().unwrap());
        assert!(claimed == exp, "Unexpected unaligned faucet payout");
        d += 1;
    }

    // Player A aligned with 2.0x holder multiplier (20000 bps) on Day 8:
    // check-in #1 (warmup -> no catch-up), streak +10% => total mult = 21000 bps => floor(300 * 2.1) = 630 INK
    align_test_whale(dispatcher);
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    let whale_claim = dispatcher.claim_daily_faucet();
    assert!(whale_claim == 630, "Unexpected 2.0x whale faucet payout");
}

#[test]
#[should_panic(expected: ('Already claimed today',))]
fn test_faucet_rejects_double_claim_same_day() {
    let dispatcher = deploy_showcase(0);
    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(2));
    dispatcher.claim_daily_faucet();
    dispatcher.claim_daily_faucet();
}

#[test]
fn test_full_40_day_calendar_parity() {
    let dispatcher = deploy_showcase(0);
    unlock_checkins(dispatcher, player_b(), 40);
    let ink_before_cal = dispatcher.get_player_snapshot(player_b()).state.ink_balance;

    let mut day: u8 = 1;
    while day <= 40 {
        cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
        dispatcher.claim_calendar_day(day);
        day += 1;
    }

    let snap = dispatcher.get_player_snapshot(player_b());
    // early_ramp boost days: 2,5,9,14,22 => +25%
    assert!(snap.state.calendar_boost_pct == 25, "Expected +25% calendar boost");
    // early_ramp packs: Days 3,11 (1 Adv each = 2), Days 8,28 (2 Exp each = 4), Day 15 (1 Deg = 1)
    assert!(snap.pack_stash.explorer_packs == 4, "Expected 4 explorer packs");
    assert!(snap.pack_stash.adventurer_packs == 2, "Expected 2 adventurer packs");
    assert!(snap.pack_stash.degen_packs == 1, "Expected 1 degen pack");
    // early_ramp wildcards: Days 6 (T4), 12 (T3), 18 (T2)
    assert!(
        dispatcher.balance_of(player_b(), encode_badge_id(4, WILDCARD_PROJECT, WILDCARD_SHAPE).into()) == 1,
        "Missing Day 6 T4 Wildcard",
    );
    assert!(
        dispatcher.balance_of(player_b(), encode_badge_id(3, WILDCARD_PROJECT, WILDCARD_SHAPE).into()) == 1,
        "Missing Day 12 T3 Wildcard",
    );
    assert!(
        dispatcher.balance_of(player_b(), encode_badge_id(2, WILDCARD_PROJECT, WILDCARD_SHAPE).into()) == 1,
        "Missing Day 18 T2 Wildcard",
    );
    // Trophy Day 40 => shiny = true
    assert!(snap.state.shiny, "Expected Day 40 shiny trait");
    // Remaining 26 resource days * 150 INK = 3900 INK
    assert!(snap.state.ink_balance - ink_before_cal == 3900, "Expected 3900 calendar INK");
}

#[test]
fn test_showcase_orthogonal_synergy_math() {
    // 2x4 Grid test matching `src/lib/inscriptionYield.ts`:
    // Slot 1: T1 Proj 0 Shape 0 (base 35), neighbor Slot 2 = Proj 0 Shape 1 (+25% project => 1.25x = 43.75)
    // Slot 2: T3 Proj 0 Shape 1 (base 10), neighbors Slot 1 (+25% proj) and Slot 6 (Proj 1 Shape 1 => +25% shape) => 1.50x = 15.0
    // Slot 6: T4 Proj 1 Shape 1 (base 5), neighbor Slot 2 (+25% shape => 1.25x = 6.25)
    // Sum = 43.75 + 15.0 + 6.25 = 65.0 => floor = 65!
    let mut grid = empty_showcase_grid();
    grid = set_showcase_slot(grid, 1, ShowcaseSlot { tier: 1, project: 0, shape: 0 });
    grid = set_showcase_slot(grid, 2, ShowcaseSlot { tier: 3, project: 0, shape: 1 });
    grid = set_showcase_slot(grid, 6, ShowcaseSlot { tier: 4, project: 1, shape: 1 });
    assert!(calculate_claimable_yield(grid) == 65, "Mismatch on mixed orthogonal yield");

    // Dual neighbor: Slot 1 (T2 base 20) + Slot 5 (T2 base 20) same proj & shape => +50% each => 30 + 30 = 60
    let mut dual_grid = empty_showcase_grid();
    dual_grid = set_showcase_slot(dual_grid, 1, ShowcaseSlot { tier: 2, project: 4, shape: 2 });
    dual_grid = set_showcase_slot(dual_grid, 5, ShowcaseSlot { tier: 2, project: 4, shape: 2 });
    assert!(calculate_claimable_yield(dual_grid) == 60, "Mismatch on dual synergy yield");
}

#[test]
fn test_split_rng_bias_invariance_and_batch_opening() {
    let entropy: felt252 = 0xdeadbeef1234;
    let player_felt: felt252 = player_a().into();

    // Verify Explorer Shape bias NEVER alters tiers or wildcard presence across 10 simulated packs
    let mut p: u32 = 0;
    while p < 10 {
        let skeletons_none = expand_pack_skeletons(entropy, player_felt, PACK_EXPLORER, p);
        let skeletons_shape2 = expand_pack_skeletons(entropy, player_felt, PACK_EXPLORER, p);
        let mut s: usize = 0;
        while s < 5 {
            let id_none = resolve_skeleton_badge_id(*skeletons_none.at(s), PACK_EXPLORER, NONE_BIAS);
            let id_s2 = resolve_skeleton_badge_id(*skeletons_shape2.at(s), PACK_EXPLORER, 2);
            let (t_none, _, _) = decode_badge_id(id_none);
            let (t_s2, _, _) = decode_badge_id(id_s2);
            assert!(t_none == t_s2, "Bias must NEVER change tier");
            assert!(is_wildcard_id(id_none) == is_wildcard_id(id_s2), "Bias must NEVER change wildcard");
            s += 1;
        }
        p += 1;
    }

    // Real onchain buy + open batch 3 Degen packs (2400 INK) using whale alignment + 4 check-ins
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);
    unlock_checkins(dispatcher, player_a(), 4);

    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.buy_packs(PACK_DEGEN, 3);
    let pulls = open_packs_vrf(dispatcher, player_a(), PACK_DEGEN, 3, 5); // Project 5 bias
    assert!(pulls.len() == 15, "Expected 15 badges from 3 packs");

    let snap = dispatcher.get_player_snapshot(player_a());
    // Started with 1 Degen pack from alignment + bought 3 - opened 3 = 1 left, nonce = 3
    assert!(snap.pack_stash.degen_packs == 1, "Expected 1 degen pack remaining");
    assert!(snap.pack_stash.degen_nonce == 3, "Expected degen nonce == 3");

    let balances = dispatcher.get_badge_balances(player_a());
    let mut sum_bal: u32 = 0;
    let mut idx: usize = 0;
    while idx < balances.len() {
        let (_, cnt) = *balances.at(idx);
        sum_bal += cnt;
        idx += 1;
    }
    assert!(sum_bal == 15, "Sum of stored balances must equal 15");
}

#[test]
fn test_all_three_forge_recipes_and_batch_and_inscribe() {
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher); // Gives 600 INK + 1 of each pack
    // Unlock 6 check-ins to claim Day 6 T4 Wildcard + INK days sequentially
    unlock_checkins(dispatcher, player_a(), 6);
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(4));
    dispatcher.claim_calendar_day(6); // +1 T4 Wildcard (id 323)
    dispatcher.claim_calendar_day(1); // +150 INK
    dispatcher.claim_calendar_day(4); // +150 INK
    dispatcher.claim_calendar_day(2); // +5% boost

    // Fund player_b via 8 daily faucets (> 2400 INK), buy & open 12 Explorer packs (2400 INK)
    unlock_checkins(dispatcher, player_b(), 8);
    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
    dispatcher.buy_packs(PACK_EXPLORER, 12); // 2400 INK => 60 badges!
    let pulls = open_packs_vrf(dispatcher, player_b(), PACK_EXPLORER, 12, 0); // Shape 0 bias
    assert!(pulls.len() == 60, "Expected 60 badges");

    // Pick 3 matching T5 badges or 2 same + 1 diff for Mixed-Project Shape Merge from Shape 0 pool
    // Or pick any 3 T5 regular Shape 0 badges with at least 2 same project, or let's find a valid trio cleanly:
    let balances = dispatcher.get_badge_balances(player_b());
    let mut t5_s0_ids: Array<u16> = array![];
    let mut bi: usize = 0;
    while bi < balances.len() {
        let (bid, cnt) = *balances.at(bi);
        if !is_wildcard_id(bid) {
            let (tier, _, shape) = decode_badge_id(bid);
            if tier == 5 && shape == 0 {
                let mut k: u32 = 0;
                while k < cnt {
                    t5_s0_ids.append(bid);
                    k += 1;
                }
            }
        }
        bi += 1;
    }
    // End-to-end onchain forge_badges and forge_batch using Shape 0 regular T5 drops
    // Pick 2 matching-project T5 Shape 0 + 1 distinct-project T5 Shape 0 (Recipe 3) or 3 same-project (Recipe 1)
    assert!(t5_s0_ids.len() >= 6, "Expected >= 6 T5 Shape 0 drops from 12 biased packs");
    let mut found_trio = false;
    let mut fb1: u16 = 0;
    let mut fb2: u16 = 0;
    let mut fb3: u16 = 0;
    let mut i0: usize = 0;
    while i0 < t5_s0_ids.len() && !found_trio {
        let c0 = *t5_s0_ids.at(i0);
        let (_, p0, _) = decode_badge_id(c0);
        let mut i1: usize = i0 + 1;
        while i1 < t5_s0_ids.len() && !found_trio {
            let c1 = *t5_s0_ids.at(i1);
            let (_, p1, _) = decode_badge_id(c1);
            if p0 == p1 {
                let mut i2: usize = 0;
                while i2 < t5_s0_ids.len() {
                    if i2 != i0 && i2 != i1 {
                        fb1 = c0;
                        fb2 = c1;
                        fb3 = *t5_s0_ids.at(i2);
                        found_trio = true;
                        break;
                    }
                    i2 += 1;
                }
            }
            i1 += 1;
        }
        i0 += 1;
    }
    if found_trio {
        let before_1 = dispatcher.balance_of(player_b(), fb1.into());
        let before_2 = dispatcher.balance_of(player_b(), fb2.into());
        let before_3 = dispatcher.balance_of(player_b(), fb3.into());
        let forged_out = forge_batch_vrf(dispatcher, player_b(), array![(fb1, fb2, fb3)].span());
        let forged_id = *forged_out.at(0);
        let (ft, _, _) = decode_badge_id(forged_id);
        assert!(ft == 4, "Expected T4 forge output");
        assert!(dispatcher.balance_of(player_b(), forged_id.into()) >= 1, "Forged output missing");
        let burned_total = before_1 + before_2 + before_3
            - dispatcher.balance_of(player_b(), fb1.into())
            - dispatcher.balance_of(player_b(), fb2.into())
            - dispatcher.balance_of(player_b(), fb3.into());
        assert!(burned_total >= 3, "Expected 3 input badges burned");

        // Also test forge_batch with 1 valid Wildcard Merge recipe on player_a using T4 Wildcard + 2 regular T5s?
        // Actually test forge_batch on player_b if we have another valid trio, or verify forge_batch with 1 trio
        let bals_after = dispatcher.get_badge_balances(player_b());
        let mut s0_after: Array<u16> = array![];
        let mut bai: usize = 0;
        while bai < bals_after.len() {
            let (bid, cnt) = *bals_after.at(bai);
            if !is_wildcard_id(bid) {
                let (tier, _, shape) = decode_badge_id(bid);
                if tier == 5 && shape == 0 {
                    let mut k: u32 = 0;
                    while k < cnt {
                        s0_after.append(bid);
                        k += 1;
                    }
                }
            }
            bai += 1;
        }
        let mut bfound = false;
        let mut bb1: u16 = 0;
        let mut bb2: u16 = 0;
        let mut bb3: u16 = 0;
        let mut j0: usize = 0;
        while j0 < s0_after.len() && !bfound {
            let c0 = *s0_after.at(j0);
            let (_, p0, _) = decode_badge_id(c0);
            let mut j1: usize = j0 + 1;
            while j1 < s0_after.len() && !bfound {
                let c1 = *s0_after.at(j1);
                let (_, p1, _) = decode_badge_id(c1);
                if p0 == p1 {
                    let mut j2: usize = 0;
                    while j2 < s0_after.len() {
                        if j2 != j0 && j2 != j1 {
                            bb1 = c0;
                            bb2 = c1;
                            bb3 = *s0_after.at(j2);
                            bfound = true;
                            break;
                        }
                        j2 += 1;
                    }
                }
                j1 += 1;
            }
            j0 += 1;
        }
        if bfound {
            let batch_out = forge_batch_vrf(dispatcher, player_b(), array![(bb1, bb2, bb3)].span());
            assert!(batch_out.len() == 1, "Expected 1 badge from commit_forge");
        }
    }

    // Test inscribe_slot on the first regular badge pulled!
    let mut regular_id: u16 = 0;
    let mut pi: usize = 0;
    while pi < pulls.len() {
        let cand = *pulls.at(pi);
        if !is_wildcard_id(cand) {
            regular_id = cand;
            break;
        }
        pi += 1;
    }
    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
    dispatcher.inscribe_slot(1, regular_id);
    assert!(dispatcher.get_showcase_yield(player_b()) >= 2, "Expected yield after inscription");

    // Also verify ERC-1155 transfer + approval
    if t5_s0_ids.len() >= 1 {
        let gift_id = *t5_s0_ids.at(0);
        // Transfer 1 badge from player_b -> player_a, or verify balance
        if dispatcher.balance_of(player_b(), gift_id.into()) >= 1 {
            cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
            dispatcher.safe_transfer_from(player_b(), player_a(), gift_id.into(), 1, array![].span());
            assert!(dispatcher.balance_of(player_a(), gift_id.into()) >= 1, "Transfer failed");
        }
    }
}

#[test]
fn test_forge_unit_all_three_recipes_directly() {
    // Recipe 1: Standard Project Merge (T5 -> T4, cost 0 INK, Project 2 guaranteed, Shape in {0,1,2})
    let b_p2_s0 = encode_badge_id(5, 2, 0);
    let b_p2_s1 = encode_badge_id(5, 2, 1);
    let b_p2_s2 = encode_badge_id(5, 2, 2);
    let wc_t5 = encode_badge_id(5, WILDCARD_PROJECT, WILDCARD_SHAPE);

    let r1 = loot_showcase::forge::resolve_forge_recipe(b_p2_s0, b_p2_s1, b_p2_s2, 123, 456, 0);
    let (rt1, rp1, rs1) = decode_badge_id(r1.output_badge_id);
    assert!(rt1 == 4 && rp1 == 2 && rs1 <= 2 && r1.ink_cost == 0, "Recipe 1 failed");

    // Recipe 2: Wildcard Merge (2x Proj 2 + 1x Wildcard => Proj 2, Shape in {0, 1})
    let r2 = loot_showcase::forge::resolve_forge_recipe(b_p2_s0, b_p2_s1, wc_t5, 123, 456, 1);
    let (rt2, rp2, rs2) = decode_badge_id(r2.output_badge_id);
    assert!(rt2 == 4 && rp2 == 2 && (rs2 == 0 || rs2 == 1), "Recipe 2 failed");

    // Recipe 3: Mixed-Project Shape Merge (2x Proj 2 Shape 0 + 1x Proj 7 Shape 0 => Shape 0, Proj in {2, 7})
    let b_p4_s0_t3 = encode_badge_id(3, 2, 0);
    let b_p4_s0_t3_alt = encode_badge_id(3, 7, 0);
    let r3 = loot_showcase::forge::resolve_forge_recipe(
        b_p4_s0_t3, b_p4_s0_t3, b_p4_s0_t3_alt, 123, 456, 2,
    );
    let (rt3, rp3, rs3) = decode_badge_id(r3.output_badge_id);
    assert!(rt3 == 2 && rs3 == 0 && (rp3 == 2 || rp3 == 7) && r3.ink_cost == 220, "Recipe 3 failed");
}

#[test]
fn test_evm_alignment_secp256k1_and_merkle() {
    let sepolia_contract: ContractAddress =
        0x045f60fab9d6885422ea8944eeca5ece4f13e56394cb168ce8e7001bf29920b9.try_into().unwrap();
    let expected_hash: u256 = 0x5e42fcb36c48e1b164e632b3daa00587788735a4394d2643c2ff0849bbc92cc3;
    assert!(
        compute_alignment_msg_hash(player_a(), sepolia_contract, 'SN_SEPOLIA') == expected_hash,
        "EIP-191 v2 hash mismatch vs TypeScript",
    );

    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);

    assert!(dispatcher.is_evm_aligned(test_evm_addr()), "Expected EVM wallet aligned");
    let snap = dispatcher.get_player_snapshot(player_a());
    assert!(snap.state.aligned, "Expected aligned flag");
    assert!(snap.state.holder_mult_bps == 20000, "Expected 2.0x mult");
    assert!(snap.state.ink_balance == 600, "Expected 600 starter INK");
    assert!(snap.pack_stash.explorer_packs == 1 && snap.pack_stash.degen_packs == 1, "Starter packs mismatch");

    // Preserve historical golden JS/Cairo Merkle hash vector parity (pure hash check)
    let golden_leaf = compute_eligibility_leaf(test_evm_addr(), 25000, 600, 1, 1, 1);
    let golden_root = sorted_pair_root(golden_leaf, 0x999999);
    let expected_js_root: felt252 = 0x3a1aa19e3e250fecad4949eb7bf5d12d3cb0b676d3a1347255481533dbba8ae;
    assert!(golden_root == expected_js_root, "JS/Cairo Merkle root mismatch");
    assert!(verify_poseidon_merkle_proof(golden_leaf, array![0x999999].span(), golden_root), "Merkle check failed");
}

#[test]
#[should_panic(expected: ('EVM wallet already claimed',))]
fn test_evm_alignment_rejects_sybil_replay() {
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);

    // Player B attempts to reuse the same EVM address
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let (sig_r, sig_s, y_parity) = sign_whale_eip191(
        player_b(), dispatcher.contract_address, chain_id,
    );
    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
    dispatcher.align_evm_wallet(
        test_evm_addr(), sig_r, sig_s, y_parity, 20000, 600, 1, 1, 1, array![0x999999].span(),
    );
}

#[test]
#[should_panic(expected: ('Wildcards cannot inscribe',))]
fn test_inscribe_rejects_wildcard() {
    let dispatcher = deploy_showcase(0);
    unlock_checkins(dispatcher, player_b(), 6);
    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(2));
    dispatcher.claim_calendar_day(6); // +1 T4 Wildcard (early_ramp)
    dispatcher.inscribe_slot(1, encode_badge_id(4, WILDCARD_PROJECT, WILDCARD_SHAPE));
}

#[test]
fn test_day_50_freeze_and_showcase_unlock() {
    let (dispatcher, nft, _) = deploy_full_stack(test_merkle_root(), 0);
    align_test_whale(dispatcher);

    let token_id: u256 = {
        let f: felt252 = player_a().into();
        f.into()
    };
    assert!(dispatcher.owner_of_showcase(token_id) == 0.try_into().unwrap(), "Should not be implicitly minted");

    // Warp past Day 50 freeze -> mint_showcase() explicitly mints ShowcaseNFT & unlocks ERC-721 transfer
    cheat_block_timestamp(
        dispatcher.contract_address, SEASON_START + SEASON_DURATION_SECS + 1, CheatSpan::Indefinite,
    );
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.mint_showcase();
    assert!(dispatcher.owner_of_showcase(token_id) == player_a(), "Minted owner mismatch");
    assert!(nft.owner_of(token_id) == player_a(), "ERC-721 owner mismatch");

    cheat_caller_address(nft.contract_address, player_a(), CheatSpan::TargetCalls(1));
    nft.transfer_from(player_a(), player_b(), token_id);
    assert!(nft.owner_of(token_id) == player_b(), "Day 50 ERC-721 transfer failed");
    assert!(dispatcher.owner_of_showcase(token_id) == player_b(), "Delegated owner mismatch");
}

#[test]
#[should_panic(expected: ('Season frozen at Day 50',))]
fn test_day_50_blocks_gameplay() {
    let dispatcher = deploy_showcase(0);
    cheat_block_timestamp(
        dispatcher.contract_address, SEASON_START + SEASON_DURATION_SECS, CheatSpan::Indefinite,
    );
    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
    dispatcher.claim_daily_faucet();
}

#[test]
#[should_panic(expected: ('Mint locked until Day 50',))]
fn test_showcase_soulbound_before_day_50() {
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.mint_showcase();
}

#[test]
fn test_testnet_advance_days_isolation() {
    let dispatcher = deploy_showcase(0);

    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(5));
    dispatcher.claim_daily_faucet();
    dispatcher.testnet_advance_days(1);
    assert!(dispatcher.get_player_snapshot(player_a()).current_season_day == 2, "Expected player_a day 2");
    dispatcher.claim_daily_faucet();
    dispatcher.claim_calendar_day(2);

    let snap_a = dispatcher.get_player_snapshot(player_a());
    assert!(snap_a.state.current_streak == 2, "Expected streak 2 after advance");
    assert!(dispatcher.get_player_snapshot(player_b()).current_season_day == 1, "player_b day should stay 1");
}

#[test]
fn test_testnet_advance_days_day50_unlock() {
    let (dispatcher, nft, _) = deploy_full_stack(test_merkle_root(), 0);
    align_test_whale(dispatcher);

    let token_id: u256 = {
        let f: felt252 = player_a().into();
        f.into()
    };

    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(2));
    dispatcher.testnet_advance_days(50);
    dispatcher.mint_showcase();

    cheat_caller_address(nft.contract_address, player_a(), CheatSpan::TargetCalls(1));
    nft.transfer_from(player_a(), player_b(), token_id);
    assert!(dispatcher.owner_of_showcase(token_id) == player_b(), "Expected unlocked transfer");

    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
    let claimed = dispatcher.claim_daily_faucet();
    assert!(claimed == 330, "player_b should remain active on Day 1");
}

#[test]
fn test_base64_rfc4648_and_multiword() {
    // Classic RFC-4648 Base64 vectors
    assert!(encode_base64(@"") == "", "b64 empty");
    assert!(encode_base64(@"f") == "Zg==", "b64 f");
    assert!(encode_base64(@"fo") == "Zm8=", "b64 fo");
    assert!(encode_base64(@"foo") == "Zm9v", "b64 foo");
    assert!(encode_base64(@"foobar") == "Zm9vYmFy", "b64 foobar");

    // Multi-word 31-byte / 93-byte (3-word) streaming boundary vectors
    assert!(
        encode_base64(@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcde")
            == "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZQ==",
        "b64 len 31",
    );
    assert!(
        encode_base64(@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef")
            == "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWY=",
        "b64 len 32",
    );
    assert!(
        encode_base64(@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789")
            == "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODk=",
        "b64 len 62",
    );
    assert!(
        encode_base64(
            @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/ABCDEFGHIJKLMNOPQRSTUVWXYZabc",
        )
            == "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODkrL0FCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaYWJj",
        "b64 len 93",
    );
    assert!(
        encode_base64(
            @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/ABCDEFGHIJKLMNOPQRSTUVWXYZabcd",
        )
            == "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODkrL0FCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaYWJjZA==",
        "b64 len 94",
    );
    assert!(
        encode_base64(
            @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/ABCDEFGHIJKLMNOPQRSTUVWXYZabcde",
        )
            == "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODkrL0FCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaYWJjZGU=",
        "b64 len 95",
    );
    assert!(
        encode_base64(
            @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
        )
            == "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODkrL0FCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaYWJjZGVm",
        "b64 len 96",
    );
    assert!(
        encode_base64(
            @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456",
        )
            == "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODkrL0FCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaYWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXowMTIzNDU2Nzg5Ky9BQkNERUZHSElKS0xNTk9QUVJTVFVWV1hZWmFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6MDEyMzQ1Ng==",
        "b64 len 187",
    );
}

#[test]
fn test_onchain_badge_uri_and_src5() {
    let (game, nft, _renderer) = deploy_full_stack(0, 0);
    assert!(game.supports_interface(ISRC5_ID), "game src5");
    assert!(game.supports_interface(IERC1155_ID), "game erc1155");
    assert!(game.supports_interface(IERC1155_METADATA_URI_ID), "game erc1155 meta");
    assert!(nft.supports_interface(ISRC5_ID), "nft src5");
    assert!(nft.supports_interface(IERC721_ID), "nft erc721");
    assert!(nft.supports_interface(IERC721_METADATA_ID), "nft erc721 meta");

    // Badge URIs (T1 Realms Circle & T5 Wildcard)
    let badge_uri_0 = game.uri(0);
    let badge_uri_wc = game.uri(324);
    assert!(badge_uri_0.len() > 200, "badge uri 0 non-empty");
    assert!(badge_uri_wc.len() > 200, "badge uri wc non-empty");
    assert!(
        badge_uri_0.at(0).unwrap() == 'd'
            && badge_uri_0.at(22).unwrap() == 'u'
            && badge_uri_0.at(27).unwrap() == '{',
        "utf8 json data uri prefix",
    );
}

#[test]
fn test_onchain_showcase_token_uri() {
    let (_game, _nft, renderer) = deploy_full_stack(0, 0);

    // Full 8-badge Shiny Showcase board render
    let mut grid = empty_showcase_grid();
    grid = set_showcase_slot(grid, 1, ShowcaseSlot { tier: 1, project: 0, shape: 0 });
    grid = set_showcase_slot(grid, 2, ShowcaseSlot { tier: 2, project: 0, shape: 0 });
    grid = set_showcase_slot(grid, 3, ShowcaseSlot { tier: 3, project: 0, shape: 1 });
    grid = set_showcase_slot(grid, 4, ShowcaseSlot { tier: 4, project: 3, shape: 1 });
    grid = set_showcase_slot(grid, 5, ShowcaseSlot { tier: 2, project: 1, shape: 0 });
    grid = set_showcase_slot(grid, 6, ShowcaseSlot { tier: 3, project: 1, shape: 2 });
    grid = set_showcase_slot(grid, 7, ShowcaseSlot { tier: 4, project: 7, shape: 2 });
    grid = set_showcase_slot(grid, 8, ShowcaseSlot { tier: 5, project: 15, shape: 3 });

    let sc_uri = renderer.render_showcase_token_uri(
        0x123456, grid, calculate_claimable_yield(grid), true,
    );
    assert!(sc_uri.len() > 3000, "showcase uri populated");
    assert!(
        sc_uri.at(0).unwrap() == 'd'
            && sc_uri.at(22).unwrap() == 'u'
            && sc_uri.at(27).unwrap() == '{',
        "showcase utf8 json data uri prefix",
    );
}

#[test]
fn test_showcase_nft_token_uri_delegation() {
    let (game, nft, _renderer) = deploy_full_stack(0, 0);
    cheat_caller_address(game.contract_address, player_a(), CheatSpan::TargetCalls(2));
    game.testnet_advance_days(50);
    game.mint_showcase();
    let token_id: u256 = {
        let f: felt252 = player_a().into();
        f.into()
    };
    let nft_uri = nft.token_uri(token_id);
    let nft_uri_camel = nft.tokenURI(token_id);
    assert!(nft_uri.len() > 1000, "nft token_uri populated");
    assert!(nft_uri == nft_uri_camel, "tokenURI alias matches token_uri");
    assert!(nft_uri.at(27).unwrap() == '{', "nft uri utf8 json prefix");
}

#[test]
#[should_panic(expected: ('Max 1 wildcard per forge',))]
fn test_forge_rejects_two_wildcards() {
    let b_p0_s0 = encode_badge_id(5, 0, 0);
    let wc_t5 = encode_badge_id(5, WILDCARD_PROJECT, WILDCARD_SHAPE);
    let loot_showcase::forge::ForgeResolution {
        output_badge_id: _, ink_cost: _, target_tier: _,
    } = loot_showcase::forge::resolve_forge_recipe(b_p0_s0, wc_t5, wc_t5, 1, 2, 0);
}

#[test]
#[should_panic(expected: ('Mixed shape needs 2+1 projects',))]
fn test_forge_rejects_three_distinct_projects_same_shape() {
    let b_p0_s0 = encode_badge_id(5, 0, 0);
    let b_p1_s0 = encode_badge_id(5, 1, 0);
    let b_p2_s0 = encode_badge_id(5, 2, 0);
    let loot_showcase::forge::ForgeResolution {
        output_badge_id: _, ink_cost: _, target_tier: _,
    } = loot_showcase::forge::resolve_forge_recipe(b_p0_s0, b_p1_s0, b_p2_s0, 1, 2, 0);
}

#[test]
#[should_panic(expected: ('T1 cannot be forged',))]
fn test_forge_rejects_tier_1() {
    let b_t1 = encode_badge_id(1, 0, 0);
    let loot_showcase::forge::ForgeResolution {
        output_badge_id: _, ink_cost: _, target_tier: _,
    } = loot_showcase::forge::resolve_forge_recipe(b_t1, b_t1, b_t1, 1, 2, 0);
}

#[test]
#[should_panic(expected: ('Mismatched badge tiers',))]
fn test_forge_rejects_mismatched_tiers() {
    let b_t5 = encode_badge_id(5, 0, 0);
    let b_t4 = encode_badge_id(4, 0, 0);
    let loot_showcase::forge::ForgeResolution {
        output_badge_id: _, ink_cost: _, target_tier: _,
    } = loot_showcase::forge::resolve_forge_recipe(b_t5, b_t5, b_t4, 1, 2, 0);
}

// ============================================================================
// Gas & Resource Benchmarks (`snforge test --detailed-resources`)
// ============================================================================
#[test]
fn bench_claim_faucet() {
    let dispatcher = deploy_showcase(0);
    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
    let claimed = dispatcher.claim_daily_faucet();
    assert!(claimed == 330, "Expected 330 INK");
}

#[test]
fn bench_open_1_pack() {
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);
    let pulls = open_packs_vrf(dispatcher, player_a(), PACK_EXPLORER, 1, 2);
    assert!(pulls.len() == 5, "Expected 5 badges");
}

#[test]
fn bench_open_5_packs() {
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);
    unlock_checkins(dispatcher, player_a(), 1);
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(2));
    dispatcher.claim_calendar_day(1); // +150 => 600 + 630 + 150 = 1380 INK
    dispatcher.buy_packs(PACK_EXPLORER, 4); // 800 INK; 1 starter + 4 = 5 packs
    let pulls = open_packs_vrf(dispatcher, player_a(), PACK_EXPLORER, 5, 1);
    assert!(pulls.len() == 25, "Expected 25 badges");
}

#[test]
fn bench_open_10_packs() {
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);
    unlock_checkins(dispatcher, player_a(), 3);
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.buy_packs(PACK_EXPLORER, 10); // 2000 INK
    let pulls = open_packs_vrf(dispatcher, player_a(), PACK_EXPLORER, 10, 1);
    assert!(pulls.len() == 50, "Expected 50 badges");
}

#[test]
fn bench_forge_1() {
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);
    unlock_checkins(dispatcher, player_a(), 3);
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.buy_packs(PACK_EXPLORER, 10); // 2000 INK
    let pulls = open_packs_vrf(dispatcher, player_a(), PACK_EXPLORER, 10, 0);
    let mut s0: Array<u16> = array![];
    let mut i: usize = 0;
    while i < pulls.len() {
        let bid = *pulls.at(i);
        if !is_wildcard_id(bid) {
            let (t, _, sh) = decode_badge_id(bid);
            if t == 5 && sh == 0 {
                s0.append(bid);
            }
        }
        i += 1;
    }
    let mut b1: u16 = 0;
    let mut b2: u16 = 0;
    let mut b3: u16 = 0;
    let mut ok = false;
    let mut i0: usize = 0;
    while i0 < s0.len() && !ok {
        let c0 = *s0.at(i0);
        let (_, p0, _) = decode_badge_id(c0);
        let mut i1: usize = i0 + 1;
        while i1 < s0.len() && !ok {
            let c1 = *s0.at(i1);
            let (_, p1, _) = decode_badge_id(c1);
            if p0 == p1 {
                let mut i2: usize = 0;
                while i2 < s0.len() {
                    if i2 != i0 && i2 != i1 {
                        b1 = c0;
                        b2 = c1;
                        b3 = *s0.at(i2);
                        ok = true;
                        break;
                    }
                    i2 += 1;
                }
            }
            i1 += 1;
        }
        i0 += 1;
    }
    assert!(ok, "Expected valid T5 trio");
    let out_arr = forge_batch_vrf(dispatcher, player_a(), array![(b1, b2, b3)].span());
    assert!(*out_arr.at(0) < 320, "Expected regular forged badge");
}

#[test]
fn bench_inscribe_slot() {
    let dispatcher = deploy_showcase(test_merkle_root());
    align_test_whale(dispatcher);
    let pulls = open_packs_vrf(dispatcher, player_a(), PACK_EXPLORER, 1, NONE_BIAS);
    let mut reg: u16 = 0;
    let mut i: usize = 0;
    while i < pulls.len() {
        let cand = *pulls.at(i);
        if !is_wildcard_id(cand) {
            reg = cand;
            break;
        }
        i += 1;
    }
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.inscribe_slot(1, reg);
    assert!(dispatcher.get_showcase_yield(player_a()) >= 2, "Expected yield");
}

#[test]
fn test_ecvrf_vector_parity_with_ts() {
    let contract: ContractAddress =
        0x045f60fab9d6885422ea8944eeca5ece4f13e56394cb168ce8e7001bf29920b9.try_into().unwrap();
    let payload_hash = compute_pack_payload_hash(2, 1, 7, 0);
    assert!(
        payload_hash == 0x5618508bb1f454d857672e72253852e93ca64c0a2d45084c9650b970f76ed80,
        "payload_hash mismatch vs TS",
    );
    let msg_hash = compute_vrf_input_hash(
        contract, 'SN_SEPOLIA', player_a(), VRF_KIND_PACK, 1, 42000, payload_hash,
    );
    assert!(
        msg_hash == 0x6f6997dd90005f647811ce9a7ac085c568dda132d5b77e71de29d1a67fbab25,
        "msg_hash mismatch vs TS",
    );
    let (h_x, h_y) = hash_to_curve(msg_hash).coordinates();
    assert!(
        h_x == 0x3577a0f6ec33f5094ab0d07010941c4d500f9cec4aa4183f0d5ac7ba5d99b33
            && h_y == 0x1f7ded5489a914b4ba51df64052f942af37d4cc246119458de18b1dac3626ae,
        "hash_to_curve mismatch vs TS",
    );
    let proof = prove_vrf_test(TEST_VRF_SK, msg_hash);
    assert!(
        proof.gamma_x == 0x2e9a530b933c6f4c82e4dbdb8bdd3aeed81e89f1e4f3bedd6a30ac5da67086c
            && proof.gamma_y == 0x35d9aa4f65441fbb8fa25ae0f382e4aade640f286ceff4c8c788beb04fde4af,
        "gamma mismatch vs TS",
    );
    assert!(
        proof.c == 0x562abba7f9c1eb04576f49df84e1b107615220feba8a65ff0aa8f43664c7e5e
            && proof.s == 0x1833bfee35643d41df237c13c19985a29fc8a2209cec1ebd9c3848f7772ec9b,
        "DLEQ (c, s) mismatch vs TS",
    );
    let out = verify_ecvrf_proof(TEST_VRF_PK_X, TEST_VRF_PK_Y, msg_hash, proof);
    assert!(
        out == 0x107d3df50208a0d4c307df50c2ba76cef35416de441948e97e0393f88c499e8,
        "VRF output mismatch vs TS",
    );
}

#[test]
fn test_snip12_starknet_alignment_hash_parity() {
    let wallet: ContractAddress = 0x3333.try_into().unwrap();
    let player: ContractAddress = 0x1111.try_into().unwrap();
    let contract: ContractAddress = 0x2222.try_into().unwrap();
    let got = compute_starknet_alignment_msg_hash(wallet, player, contract, 'SN_SEPOLIA');
    let expected: felt252 = 0x1cea3753ab6045713f28b16c08c8ddbc3037b4f6e55c0f33cfd2d28529edee9;
    assert!(got == expected, "SNIP-12 Rev 1 hash mismatch vs starknet.js");

    // Commutative capped combiner checks (2.00x / 20000 bps cap)
    assert!(combine_holder_mult_bps(10000, 15000) == 15000, "1.0 + 1.5 failed");
    assert!(combine_holder_mult_bps(15000, 15000) == 20000, "1.5 + 1.5 failed");
    assert!(combine_holder_mult_bps(16000, 16000) == 20000, "1.6 + 1.6 cap failed");
    assert!(combine_holder_mult_bps(18000, 15000) == 20000, "1.8 + 1.5 cap failed");
    assert!(combine_holder_mult_bps(15000, 18000) == 20000, "1.5 + 1.8 cap failed");
    assert!(combine_holder_mult_bps(20000, 20000) == 20000, "2.0 + 2.0 cap failed");
}

#[test]
#[should_panic(expected: ('Starknet wallet already claimed',))]
fn test_starknet_self_alignment_and_replay_rejection() {
    let leaf_a = compute_starknet_eligibility_leaf(player_a(), 15000, 250, 1, 0, 0);
    let sn_root = sorted_pair_root(leaf_a, 0x888888);
    let dispatcher = deploy_showcase_with_roots(0, sn_root);

    // Self-alignment requires empty signature when starknet_wallet == caller
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.align_starknet_wallet(
        player_a(), array![].span(), 15000, 250, 1, 0, 0, array![0x888888].span(),
    );
    assert!(dispatcher.is_starknet_aligned(player_a()), "Expected Starknet wallet claimed");
    let snap = dispatcher.get_player_snapshot(player_a());
    assert!(snap.state.starknet_aligned, "Expected starknet_aligned flag");
    assert!(snap.state.holder_mult_bps == 15000, "Expected 1.5x");
    assert!(snap.state.ink_balance == 250, "Expected 250 INK");

    // Player B attempts replay of player_a's Starknet address
    cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
    dispatcher.align_starknet_wallet(
        player_a(), array![].span(), 15000, 250, 1, 0, 0, array![0x888888].span(),
    );
}

#[test]
fn test_dual_lane_evm_plus_starknet_capped_commutative() {
    // Case 1: EVM (2.5x, 600, 1/1/1) FIRST, then linked Starknet (2.0x, 400, 1/1/0) -> capped 2.5x, 1000 INK, 2/2/1 packs
    let (mock_sn, mock_admin) = deploy_mock_src6();
    let sn_leaf = compute_starknet_eligibility_leaf(mock_sn, 20000, 400, 1, 1, 0);
    let sn_root = sorted_pair_root(sn_leaf, 0x777777);
    let dispatcher = deploy_showcase_with_roots(test_merkle_root(), sn_root);

    align_test_whale(dispatcher);

    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let expected_hash = compute_starknet_alignment_msg_hash(
        mock_sn, player_a(), dispatcher.contract_address, chain_id,
    );
    mock_admin.set_expected(expected_hash, 0xabc123);

    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.align_starknet_wallet(
        mock_sn, array![0xabc123].span(), 20000, 400, 1, 1, 0, array![0x777777].span(),
    );
    let snap1 = dispatcher.get_player_snapshot(player_a());
    assert!(snap1.state.aligned && snap1.state.starknet_aligned, "Expected both lanes aligned");
    assert!(snap1.state.holder_mult_bps == 20000, "Expected 2.0x cap");
    assert!(snap1.state.ink_balance == 1000, "Expected 600+400 INK");
    assert!(
        snap1.pack_stash.explorer_packs == 2
            && snap1.pack_stash.adventurer_packs == 2
            && snap1.pack_stash.degen_packs == 1,
        "Expected combined starter packs",
    );

    // Case 2: Starknet (1.5x, 250) FIRST, then EVM (2.0x, 600) -> still capped 2.0x
    let (mock_sn2, mock_admin2) = deploy_mock_src6();
    let sn_leaf2 = compute_starknet_eligibility_leaf(mock_sn2, 15000, 250, 1, 0, 0);
    let sn_root2 = sorted_pair_root(sn_leaf2, 0x666666);
    let dispatcher2 = deploy_showcase_with_roots(test_merkle_root(), sn_root2);

    let hash2 = compute_starknet_alignment_msg_hash(
        mock_sn2, player_a(), dispatcher2.contract_address, chain_id,
    );
    mock_admin2.set_expected(hash2, 0xdef456);

    cheat_caller_address(dispatcher2.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher2.align_starknet_wallet(
        mock_sn2, array![0xdef456].span(), 15000, 250, 1, 0, 0, array![0x666666].span(),
    );
    align_test_whale(dispatcher2);
    let snap2 = dispatcher2.get_player_snapshot(player_a());
    assert!(snap2.state.aligned && snap2.state.starknet_aligned, "Expected both lanes aligned");
    assert!(snap2.state.holder_mult_bps == 20000, "Expected 2.0x cap regardless of order");
    assert!(snap2.state.ink_balance == 850, "Expected 250+600 INK");

    // Case 3: Owner can rotate Starknet root
    cheat_caller_address(dispatcher2.contract_address, owner_addr(), CheatSpan::TargetCalls(1));
    dispatcher2.set_starknet_eligibility_merkle_root(0x555555);
    assert!(dispatcher2.get_starknet_merkle_root() == 0x555555, "Root update failed");
}

#[test]
#[should_panic(expected: ('Invalid Starknet signature',))]
fn test_starknet_alignment_rejects_bad_src6_signature() {
    let (mock_sn, mock_admin) = deploy_mock_src6();
    let sn_leaf = compute_starknet_eligibility_leaf(mock_sn, 15000, 250, 1, 0, 0);
    let sn_root = sorted_pair_root(sn_leaf, 0x777777);
    let dispatcher = deploy_showcase_with_roots(0, sn_root);
    mock_admin.set_expected(0x1234, 0x9999);

    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.align_starknet_wallet(
        mock_sn, array![0xbad].span(), 15000, 250, 1, 0, 0, array![0x777777].span(),
    );
}

#[test]
#[should_panic(expected: ('Only owner',))]
fn test_set_starknet_root_rejects_non_owner() {
    let dispatcher = deploy_showcase_with_roots(0, 0);
    cheat_caller_address(dispatcher.contract_address, player_a(), CheatSpan::TargetCalls(1));
    dispatcher.set_starknet_eligibility_merkle_root(0x123);
}

#[test]
fn test_warmup_bounded_late_catchup_and_cap() {
    // Pure helper checks across Day 1, Day 15 (+7000 bps), Day 30 (capped +10000 bps), and 20000 ceiling
    assert!(compute_effective_faucet_holder_bps(10000, 1, 2) == 10000, "D1 gets 0 catchup");
    assert!(compute_effective_faucet_holder_bps(10000, 15, 1) == 10000, "Checkin 1 warmup");
    assert!(compute_effective_faucet_holder_bps(10000, 15, 2) == 17000, "Checkin 2 active");
    assert!(compute_effective_faucet_holder_bps(10000, 15, 11) == 17000, "Checkin 11 active");
    assert!(compute_effective_faucet_holder_bps(10000, 15, 12) == 10000, "Checkin 12 expired");
    assert!(compute_effective_faucet_holder_bps(10000, 30, 5) == 20000, "D30 capped +10000");
    assert!(compute_effective_faucet_holder_bps(16000, 25, 3) == 20000, "Combined capped 20000");

    // End-to-end onchain check: player_b joins Day 15 (Week 2, +7000 bps bonus on check-ins #2..#11)
    let dispatcher = deploy_showcase(0);
    let mut i: u64 = 0;
    while i < 12 {
        let day = 15 + i;
        cheat_block_timestamp(
            dispatcher.contract_address,
            SEASON_START + (day - 1) * SECONDS_PER_DAY + 100,
            CheatSpan::Indefinite,
        );
        cheat_caller_address(dispatcher.contract_address, player_b(), CheatSpan::TargetCalls(1));
        let claimed = dispatcher.claim_daily_faucet();
        let snap = dispatcher.get_player_snapshot(player_b());
        let raw_streak_pct: u64 = snap.state.current_streak.into() * 10;
        let expected_streak_pct: u64 = if raw_streak_pct > 60 { 60 } else { raw_streak_pct };
        let expected_holder_bps: u64 = if i == 0 || i == 11 { 10000 } else { 17000 };
        let expected = (300_u64 * (expected_holder_bps + expected_streak_pct * 100)) / 10000;
        assert!(claimed == expected, "Unexpected Day 15 late-catchup payout");
        i += 1;
    }
    let final_snap = dispatcher.get_player_snapshot(player_b());
    assert!(final_snap.state.first_claim_day == 15, "Expected first_claim_day 15");
    assert!(final_snap.state.total_checkins == 12, "Expected total_checkins 12");

    // Align after joining on Day 15: player_a aligns 1.6x, total still clamped at 2.0x (20000 bps)
    let leaf_a = compute_starknet_eligibility_leaf(player_a(), 16000, 0, 0, 0, 0);
    let disp2 = deploy_showcase_with_roots(0, leaf_a);
    cheat_block_timestamp(
        disp2.contract_address, SEASON_START + 14 * SECONDS_PER_DAY + 100, CheatSpan::Indefinite,
    );
    cheat_caller_address(disp2.contract_address, player_a(), CheatSpan::TargetCalls(1));
    disp2.claim_daily_faucet(); // #1 warmup -> 330
    cheat_caller_address(disp2.contract_address, player_a(), CheatSpan::TargetCalls(1));
    disp2.align_starknet_wallet(player_a(), array![].span(), 16000, 0, 0, 0, 0, array![].span());
    cheat_block_timestamp(
        disp2.contract_address, SEASON_START + 15 * SECONDS_PER_DAY + 100, CheatSpan::Indefinite,
    );
    cheat_caller_address(disp2.contract_address, player_a(), CheatSpan::TargetCalls(1));
    let aligned_late = disp2.claim_daily_faucet(); // #2 active: min(20000, 16000+7000)=20000 + 20% = 660
    assert!(aligned_late == 660, "Expected 20000 total cap after late align");
}

#[test]
fn test_s300_gacha_odds_bias_and_adventurer_project_bias() {
    // validate_pack_bias accepts 0..15 and NONE_BIAS for Adventurer
    validate_pack_bias(PACK_ADVENTURER, NONE_BIAS);
    let mut b: u8 = 0;
    while b < 16 {
        validate_pack_bias(PACK_ADVENTURER, b);
        b += 1;
    }

    // Empirical sweep over 200 packs (1000 rolls) per pack type
    let entropy: felt252 = 0x5151_300_1234;
    let player_felt: felt252 = player_a().into();
    let mut exp_shape_hits: u32 = 0;
    let mut exp_non_wc: u32 = 0;
    let mut adv_wc: u32 = 0;
    let mut adv_t2: u32 = 0;
    let mut adv_proj_hits: u32 = 0;
    let mut adv_non_wc: u32 = 0;
    let mut deg_wc: u32 = 0;
    let mut deg_proj_hits: u32 = 0;
    let mut deg_non_wc: u32 = 0;

    let mut p: u32 = 0;
    while p < 200 {
        let es = expand_pack_skeletons(entropy, player_felt, PACK_EXPLORER, p);
        let as_ = expand_pack_skeletons(entropy, player_felt, PACK_ADVENTURER, p);
        let ds = expand_pack_skeletons(entropy, player_felt, PACK_DEGEN, p);
        let mut s: usize = 0;
        while s < 5 {
            let eid = resolve_skeleton_badge_id(*es.at(s), PACK_EXPLORER, 2);
            if !is_wildcard_id(eid) {
                exp_non_wc += 1;
                let (_, _, sh) = decode_badge_id(eid);
                if sh == 2 { exp_shape_hits += 1; }
            }
            let aid = resolve_skeleton_badge_id(*as_.at(s), PACK_ADVENTURER, 12);
            if is_wildcard_id(aid) {
                adv_wc += 1;
            } else {
                adv_non_wc += 1;
                let (t, pr, _) = decode_badge_id(aid);
                if t == 2 { adv_t2 += 1; }
                if pr == 12 { adv_proj_hits += 1; }
            }
            let did = resolve_skeleton_badge_id(*ds.at(s), PACK_DEGEN, 12);
            if is_wildcard_id(did) {
                deg_wc += 1;
            } else {
                deg_non_wc += 1;
                let (_, pr, _) = decode_badge_id(did);
                if pr == 12 { deg_proj_hits += 1; }
            }
            s += 1;
        }
        p += 1;
    }

    assert!(adv_t2 > 0, "Adventurer should drop T2 badges");
    assert!(adv_wc > deg_wc, "Adventurer 10% WC should exceed Degen 5%");
    assert!(exp_shape_hits * 100 / exp_non_wc > 70, "Explorer shape bias ~80%");
    assert!(adv_proj_hits * 100 / adv_non_wc > 8 && adv_proj_hits * 100 / adv_non_wc < 25, "Adventurer proj bias ~15%");
    assert!(deg_proj_hits * 100 / deg_non_wc > 35 && deg_proj_hits * 100 / deg_non_wc < 55, "Degen proj bias ~45%");
}

#[test]
fn test_hyperloot_svg_metadata_project_12() {
    let (game, _, _) = deploy_full_stack(0, 0);
    // Project 12, Shape 0, Tier 5 => id = 4*64 + 12*4 + 0 = 304
    let uri = game.uri(encode_badge_id(5, 12, 0).into());
    assert!(uri.len() > 200, "HyperLoot uri non-empty");
    // Check substring "HyperLoot" appears in JSON metadata
    let needle: ByteArray = "HyperLoot";
    let mut found = false;
    if uri.len() >= needle.len() {
        let max_i = uri.len() - needle.len();
        let mut i: usize = 0;
        while i <= max_i && !found {
            let mut m = true;
            let mut j: usize = 0;
            while j < needle.len() {
                if uri.at(i + j).unwrap() != needle.at(j).unwrap() {
                    m = false;
                    break;
                }
                j += 1;
            }
            if m { found = true; }
            i += 1;
        }
    }
    assert!(found, "Expected HyperLoot in project 12 metadata");
}
