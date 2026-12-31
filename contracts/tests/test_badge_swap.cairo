use core::num::traits::Zero;
use loot_showcase::badge_swap::{
    ANY_FILTER, IBadgeSwapDispatcher, IBadgeSwapDispatcherTrait, IBadgeSwapSafeDispatcher,
    IBadgeSwapSafeDispatcherTrait, MAX_OPEN_ORDERS_PER_USER, MAX_ORDER_DURATION_SECS,
    MAX_ORDER_QTY, OrderMeta, OrderMetaStorePacking, PackedWantRules, PackedWantRulesStorePacking,
    STATUS_CANCELLED, STATUS_FILLED, STATUS_NONE, STATUS_OPEN, WantRule, badge_matches_rule,
};
use loot_showcase::loot_showcase::{ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait};
use loot_showcase::standards::{IERC1155_RECEIVER_ID, ISRC5, IERC1155Receiver};
use loot_showcase::types::{
    NUM_BADGE_IDS, SEASON_DURATION_SECS, WILDCARD_PROJECT, WILDCARD_SHAPE, encode_badge_id,
};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, map_entry_address,
    start_cheat_block_timestamp, start_cheat_caller_address, stop_cheat_caller_address, store,
};
use starknet::ContractAddress;

const SEASON_START: u64 = 1_700_000_000;
const VRF_PK_X: felt252 = 0x55250c2e64771e60858b018ae0d8b98a324e2206bf597c9b3bc98cc0197dfbe;
const VRF_PK_Y: felt252 = 0x64ba606acd0aea10780508b5890d561ec8269498ae667a11d6358cf77d9406d;

fn owner() -> ContractAddress {
    0x111111.try_into().unwrap()
}

fn alice() -> ContractAddress {
    0x222222.try_into().unwrap()
}

fn bob() -> ContractAddress {
    0x333333.try_into().unwrap()
}

fn charlie() -> ContractAddress {
    0x444444.try_into().unwrap()
}

fn zero_addr() -> ContractAddress {
    Zero::zero()
}

fn deploy_stack() -> (ContractAddress, ContractAddress) {
    let ren_cls = declare("ShowcaseSvgRenderer").unwrap().contract_class();
    let (ren_addr, _) = ren_cls.deploy(@array![]).unwrap();

    let game_cls = declare("LootShowcase").unwrap().contract_class();
    let mut game_args: Array<felt252> = array![];
    game_args.append(owner().into());
    game_args.append(SEASON_START.into());
    game_args.append(0);
    game_args.append(0);
    game_args.append(VRF_PK_X);
    game_args.append(VRF_PK_Y);
    game_args.append(ren_addr.into());
    let (game_addr, _) = game_cls.deploy(@game_args).unwrap();

    let swap_cls = declare("BadgeSwap").unwrap().contract_class();
    let (swap_addr, _) = swap_cls.deploy(@array![game_addr.into()]).unwrap();

    start_cheat_block_timestamp(game_addr, SEASON_START + 1000);
    start_cheat_block_timestamp(swap_addr, SEASON_START + 1000);

    (game_addr, swap_addr)
}

fn set_ts(game: ContractAddress, swap: ContractAddress, ts: u64) {
    start_cheat_block_timestamp(game, ts);
    start_cheat_block_timestamp(swap, ts);
}

fn seed_badge(game: ContractAddress, player: ContractAddress, id: u16, amount: u32) {
    let slot = map_entry_address(
        selector!("badge_balances"), array![player.into(), id.into()].span(),
    );
    store(game, slot, array![amount.into()].span());
}

fn approve_swap(game: ContractAddress, player: ContractAddress, swap: ContractAddress, ok: bool) {
    start_cheat_caller_address(game, player);
    ILootShowcaseDispatcher { contract_address: game }.set_approval_for_all(swap, ok);
    stop_cheat_caller_address(game);
}

fn gd(game: ContractAddress) -> ILootShowcaseDispatcher {
    ILootShowcaseDispatcher { contract_address: game }
}

fn sw(swap: ContractAddress) -> IBadgeSwapDispatcher {
    IBadgeSwapDispatcher { contract_address: swap }
}

fn sw_safe(swap: ContractAddress) -> IBadgeSwapSafeDispatcher {
    IBadgeSwapSafeDispatcher { contract_address: swap }
}

#[starknet::interface]
trait IMaliciousSetup<TContractState> {
    fn configure(
        ref self: TContractState,
        swap_addr: ContractAddress,
        game_addr: ContractAddress,
        attack_mode: u8,
        target_order_id: u64,
        expected_offer_id: u16,
        expected_offer_qty: u32,
        expected_want_qty: u32,
        taker_badge_id: u16,
    );
    fn execute_fill(
        ref self: TContractState,
        order_id: u64,
        expected_offer_id: u16,
        expected_offer_qty: u32,
        expected_want_qty: u32,
        taker_badge_id: u16,
    );
}

#[starknet::contract]
mod MaliciousSwapReceiver {
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};
    use starknet::{ContractAddress, get_contract_address};
    use loot_showcase::badge_swap::{
        ANY_FILTER, IBadgeSwapDispatcher, IBadgeSwapDispatcherTrait, WantRule,
    };
    use loot_showcase::loot_showcase::{ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait};
    use super::{IERC1155_RECEIVER_ID, IERC1155Receiver, IMaliciousSetup, ISRC5};

    #[storage]
    struct Storage {
        swap_addr: ContractAddress,
        game_addr: ContractAddress,
        attack_mode: u8, // 1 = reenter fill_order, 2 = reenter cancel_order, 3 = reenter create_order
        target_order_id: u64,
        expected_offer_id: u16,
        expected_offer_qty: u32,
        expected_want_qty: u32,
        taker_badge_id: u16,
        triggered: bool,
    }

    #[abi(embed_v0)]
    impl SetupImpl of IMaliciousSetup<ContractState> {
        fn configure(
            ref self: ContractState,
            swap_addr: ContractAddress,
            game_addr: ContractAddress,
            attack_mode: u8,
            target_order_id: u64,
            expected_offer_id: u16,
            expected_offer_qty: u32,
            expected_want_qty: u32,
            taker_badge_id: u16,
        ) {
            self.swap_addr.write(swap_addr);
            self.game_addr.write(game_addr);
            self.attack_mode.write(attack_mode);
            self.target_order_id.write(target_order_id);
            self.expected_offer_id.write(expected_offer_id);
            self.expected_offer_qty.write(expected_offer_qty);
            self.expected_want_qty.write(expected_want_qty);
            self.taker_badge_id.write(taker_badge_id);
            self.triggered.write(false);

            ILootShowcaseDispatcher { contract_address: game_addr }
                .set_approval_for_all(swap_addr, true);
        }

        fn execute_fill(
            ref self: ContractState,
            order_id: u64,
            expected_offer_id: u16,
            expected_offer_qty: u32,
            expected_want_qty: u32,
            taker_badge_id: u16,
        ) {
            IBadgeSwapDispatcher { contract_address: self.swap_addr.read() }
                .fill_order(
                    order_id,
                    expected_offer_id,
                    expected_offer_qty,
                    expected_want_qty,
                    taker_badge_id,
                );
        }
    }

    #[abi(embed_v0)]
    impl Src5Impl of ISRC5<ContractState> {
        fn supports_interface(self: @ContractState, interface_id: felt252) -> bool {
            interface_id == IERC1155_RECEIVER_ID
        }
    }

    #[abi(embed_v0)]
    impl ReceiverImpl of IERC1155Receiver<ContractState> {
        fn on_erc1155_received(
            ref self: ContractState,
            operator: ContractAddress,
            from: ContractAddress,
            token_id: u256,
            value: u256,
            data: Span<felt252>,
        ) -> felt252 {
            if !self.triggered.read() {
                self.triggered.write(true);
                let mode = self.attack_mode.read();
                let swap_d = IBadgeSwapDispatcher { contract_address: self.swap_addr.read() };
                if mode == 1 {
                    swap_d
                        .fill_order(
                            self.target_order_id.read(),
                            self.expected_offer_id.read(),
                            self.expected_offer_qty.read(),
                            self.expected_want_qty.read(),
                            self.taker_badge_id.read(),
                        );
                } else if mode == 2 {
                    swap_d.cancel_order(self.target_order_id.read());
                } else if mode == 3 {
                    let rule = WantRule { tier: 5, project: ANY_FILTER, shape: ANY_FILTER };
                    let _ = swap_d
                        .create_order(
                            0.try_into().unwrap(),
                            self.taker_badge_id.read(),
                            1,
                            1,
                            array![rule].span(),
                            3600,
                        );
                }
            }
            let _ = (operator, from, token_id, value, data, get_contract_address());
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
}

#[test]
fn test_badge_swap_config_and_packing_roundtrip() {
    let (game, swap) = deploy_stack();
    let (got_game, got_start, got_end, got_max) = sw(swap).get_config();
    assert(got_game == game, 'game mismatch');
    assert(got_start == SEASON_START, 'start mismatch');
    assert(got_end == SEASON_START + SEASON_DURATION_SECS, 'end mismatch');
    assert(got_max == MAX_OPEN_ORDERS_PER_USER, 'max orders mismatch');

    let meta = OrderMeta {
        offer_badge_id: 324,
        offer_qty: 1000,
        want_qty: 999,
        expiry: SEASON_START + 123456,
        status: STATUS_OPEN,
        want_rules_count: 4,
    };
    assert(OrderMetaStorePacking::unpack(OrderMetaStorePacking::pack(meta)) == meta, 'meta pack');

    let rules = PackedWantRules {
        rule0: WantRule { tier: 1, project: 0, shape: 3 },
        rule1: WantRule { tier: ANY_FILTER, project: WILDCARD_PROJECT, shape: WILDCARD_SHAPE },
        rule2: WantRule { tier: 4, project: 15, shape: ANY_FILTER },
        rule3: WantRule { tier: 5, project: ANY_FILTER, shape: 2 },
    };
    assert(
        PackedWantRulesStorePacking::unpack(PackedWantRulesStorePacking::pack(rules)) == rules,
        'rules pack',
    );

    let missing = sw(swap).get_order(999);
    assert(missing.status == STATUS_NONE && !missing.is_fillable, 'missing order');
}

#[test]
fn test_constructor_rejects_zero_address() {
    let swap_cls = declare("BadgeSwap").unwrap().contract_class();
    let res = swap_cls.deploy(@array![0]);
    assert(res.is_err(), 'zero address should fail');
    match res {
        Result::Ok(_) => panic!("expected deploy error"),
        Result::Err(err) => {
            assert(err.len() > 0 && *err.at(0) == 'Invalid showcase address', 'wrong panic');
        },
    }
}

#[test]
fn test_public_board_multi_qty_swap_happy_path() {
    let (game, swap) = deploy_stack();
    let offer_id = encode_badge_id(3, 0, 0); // T3 Realms Circle
    let want_id = encode_badge_id(4, 0, 1); // T4 Realms Square

    seed_badge(game, alice(), offer_id, 5);
    seed_badge(game, bob(), want_id, 4);
    approve_swap(game, alice(), swap, true);
    approve_swap(game, bob(), swap, true);

    start_cheat_caller_address(swap, alice());
    let rule = WantRule { tier: 4, project: 0, shape: 1 };
    let order_id = sw(swap)
        .create_order(zero_addr(), offer_id, 2, 3, array![rule].span(), 7200);
    stop_cheat_caller_address(swap);

    let view = sw(swap).get_order(order_id);
    assert(view.status == STATUS_OPEN, 'should be open');
    assert(view.is_fillable, 'should be fillable');
    assert(view.offer_badge_id == offer_id && view.offer_qty == 2 && view.want_qty == 3, 'fields');
    assert(view.want_rules.len() == 1, 'rule len');

    let (active, total) = sw(swap).get_active_orders(0, 10);
    assert(total == 1 && active.len() == 1, 'active count');

    start_cheat_caller_address(swap, bob());
    sw(swap).fill_order(order_id, offer_id, 2, 3, want_id);
    stop_cheat_caller_address(swap);

    assert(gd(game).balance_of(alice(), offer_id.into()) == 3, 'alice offer bal');
    assert(gd(game).balance_of(bob(), offer_id.into()) == 2, 'bob offer bal');
    assert(gd(game).balance_of(alice(), want_id.into()) == 3, 'alice want bal');
    assert(gd(game).balance_of(bob(), want_id.into()) == 1, 'bob want bal');

    let filled = sw(swap).get_order(order_id);
    assert(filled.status == STATUS_FILLED && !filled.is_fillable, 'should be filled');
    let (active_after, total_after) = sw(swap).get_active_orders(0, 10);
    assert(total_after == 0 && active_after.len() == 0, 'active cleared');
    assert(sw(swap).get_user_orders(alice()).len() == 0, 'maker cleared');
}

#[test]
fn test_want_rule_synergy_and_wildcard_matching() {
    let t3_realms_circle = encode_badge_id(3, 0, 0);
    let t3_realms_square = encode_badge_id(3, 0, 1);
    let t3_treasure_circle = encode_badge_id(3, 1, 0);
    let t3_wildcard = encode_badge_id(3, WILDCARD_PROJECT, WILDCARD_SHAPE);
    let t4_wildcard = encode_badge_id(4, WILDCARD_PROJECT, WILDCARD_SHAPE);

    // Exact standard badge
    let r_exact = WantRule { tier: 3, project: 0, shape: 0 };
    assert(badge_matches_rule(t3_realms_circle, r_exact), 'exact hit');
    assert(!badge_matches_rule(t3_realms_square, r_exact), 'exact miss shape');
    assert(!badge_matches_rule(t3_wildcard, r_exact), 'exact miss wc');

    // Exact tier Wildcard
    let r_t3_wc = WantRule { tier: 3, project: WILDCARD_PROJECT, shape: WILDCARD_SHAPE };
    assert(badge_matches_rule(t3_wildcard, r_t3_wc), 't3 wc hit');
    assert(!badge_matches_rule(t4_wildcard, r_t3_wc), 't3 wc miss tier');
    assert(!badge_matches_rule(t3_realms_circle, r_t3_wc), 't3 wc miss std');

    // Any Wildcard
    let r_any_wc = WantRule { tier: ANY_FILTER, project: WILDCARD_PROJECT, shape: WILDCARD_SHAPE };
    assert(badge_matches_rule(t3_wildcard, r_any_wc), 'any wc hit t3');
    assert(badge_matches_rule(t4_wildcard, r_any_wc), 'any wc hit t4');
    assert(!badge_matches_rule(t3_realms_circle, r_any_wc), 'any wc miss std');

    // Project synergy (rejects Wildcard)
    let r_proj = WantRule { tier: 3, project: 0, shape: ANY_FILTER };
    assert(badge_matches_rule(t3_realms_circle, r_proj), 'proj hit 1');
    assert(badge_matches_rule(t3_realms_square, r_proj), 'proj hit 2');
    assert(!badge_matches_rule(t3_treasure_circle, r_proj), 'proj miss');
    assert(!badge_matches_rule(t3_wildcard, r_proj), 'proj rejects wc');

    // Shape synergy (rejects Wildcard)
    let r_shape = WantRule { tier: 3, project: ANY_FILTER, shape: 0 };
    assert(badge_matches_rule(t3_realms_circle, r_shape), 'shape hit 1');
    assert(badge_matches_rule(t3_treasure_circle, r_shape), 'shape hit 2');
    assert(!badge_matches_rule(t3_realms_square, r_shape), 'shape miss');
    assert(!badge_matches_rule(t3_wildcard, r_shape), 'shape rejects wc');

    // Tier-only (accepts standard + tier Wildcard)
    let r_tier = WantRule { tier: 3, project: ANY_FILTER, shape: ANY_FILTER };
    assert(badge_matches_rule(t3_realms_circle, r_tier), 'tier hit std');
    assert(badge_matches_rule(t3_wildcard, r_tier), 'tier hit wc');
    assert(!badge_matches_rule(t4_wildcard, r_tier), 'tier miss');
}

#[test]
#[feature("safe_dispatcher")]
fn test_direct_otc_and_multi_rule_matching() {
    let (game, swap) = deploy_stack();
    let offer_id = encode_badge_id(2, 0, 0);
    let acceptable_b = encode_badge_id(2, 1, 2);
    let wrong_badge = encode_badge_id(2, 2, 3);

    seed_badge(game, alice(), offer_id, 1);
    seed_badge(game, bob(), acceptable_b, 1);
    seed_badge(game, charlie(), acceptable_b, 1);
    approve_swap(game, alice(), swap, true);
    approve_swap(game, bob(), swap, true);
    approve_swap(game, charlie(), swap, true);

    let rules = array![
        WantRule { tier: 2, project: 5, shape: 0 },
        WantRule { tier: 2, project: WILDCARD_PROJECT, shape: WILDCARD_SHAPE },
        WantRule { tier: 2, project: 1, shape: ANY_FILTER },
        WantRule { tier: 1, project: ANY_FILTER, shape: ANY_FILTER },
    ];

    start_cheat_caller_address(swap, alice());
    let oid = sw(swap).create_order(bob(), offer_id, 1, 1, rules.span(), 3600);
    stop_cheat_caller_address(swap);

    let (bob_in, bob_total) = sw(swap).get_incoming_offers(bob(), 0, 10);
    assert(bob_total == 1 && bob_in.len() == 1 && *bob_in.at(0).order_id == oid, 'bob incoming');
    let (ch_in, ch_total) = sw(swap).get_incoming_offers(charlie(), 0, 10);
    assert(ch_total == 0 && ch_in.len() == 0, 'charlie empty');

    // Charlie cannot fill Bob's Direct OTC offer
    start_cheat_caller_address(swap, charlie());
    let res_ch = sw_safe(swap).fill_order(oid, offer_id, 1, 1, acceptable_b);
    stop_cheat_caller_address(swap);
    assert(res_ch.is_err(), 'non-taker should fail');

    // Bob cannot fill with non-matching badge
    start_cheat_caller_address(swap, bob());
    let res_bad = sw_safe(swap).fill_order(oid, offer_id, 1, 1, wrong_badge);
    assert(res_bad.is_err(), 'wrong badge should fail');

    // Bob fills with rule[2] match
    sw(swap).fill_order(oid, offer_id, 1, 1, acceptable_b);
    stop_cheat_caller_address(swap);

    let (_, bob_total_after) = sw(swap).get_incoming_offers(bob(), 0, 10);
    assert(bob_total_after == 0, 'bob incoming cleared');
    assert(gd(game).balance_of(bob(), offer_id.into()) == 1, 'bob got offer');
    assert(gd(game).balance_of(alice(), acceptable_b.into()) == 1, 'alice got want');
}

#[test]
#[feature("safe_dispatcher")]
fn test_cancel_and_swap_and_pop_indices() {
    let (game, swap) = deploy_stack();
    let offer_id = encode_badge_id(5, 0, 0);
    seed_badge(game, alice(), offer_id, 10);
    approve_swap(game, alice(), swap, true);
    let rule = WantRule { tier: 5, project: ANY_FILTER, shape: ANY_FILTER };

    start_cheat_caller_address(swap, alice());
    let o1 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
    let o2 = sw(swap).create_order(bob(), offer_id, 1, 1, array![rule].span(), 3600);
    let o3 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
    let o4 = sw(swap).create_order(bob(), offer_id, 1, 1, array![rule].span(), 3600);
    let o5 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);

    // Non-maker cannot cancel
    stop_cheat_caller_address(swap);
    start_cheat_caller_address(swap, bob());
    assert(sw_safe(swap).cancel_order(o2).is_err(), 'non-maker cancel');
    stop_cheat_caller_address(swap);

    // Cancel middle (o2), first (o1), last (o5)
    start_cheat_caller_address(swap, alice());
    sw(swap).cancel_order(o2);
    sw(swap).cancel_order(o1);
    sw(swap).cancel_order(o5);
    stop_cheat_caller_address(swap);

    assert(sw(swap).get_order(o2).status == STATUS_CANCELLED, 'o2 cancelled');
    let (active, total) = sw(swap).get_active_orders(0, 10);
    assert(total == 2 && active.len() == 2, '2 active remain');
    assert(sw(swap).get_user_orders(alice()).len() == 2, '2 maker remain');
    let (bob_in, bob_total) = sw(swap).get_incoming_offers(bob(), 0, 10);
    assert(bob_total == 1 && *bob_in.at(0).order_id == o4, 'o4 remains for bob');
    let _ = o3;

    // Double cancel fails
    start_cheat_caller_address(swap, alice());
    assert(sw_safe(swap).cancel_order(o2).is_err(), 'double cancel');
    stop_cheat_caller_address(swap);
}

#[test]
#[feature("safe_dispatcher")]
fn test_prune_stale_all_four_reasons() {
    let (game, swap) = deploy_stack();
    let offer_id = encode_badge_id(5, 0, 0);
    seed_badge(game, alice(), offer_id, 2);
    approve_swap(game, alice(), swap, true);
    let rule = WantRule { tier: 5, project: ANY_FILTER, shape: ANY_FILTER };

    start_cheat_caller_address(swap, alice());
    let o_exp = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 100);
    let o_bal = sw(swap).create_order(zero_addr(), offer_id, 2, 1, array![rule].span(), 7200);
    let o_app = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 7200);
    let o_day50 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 7200);
    stop_cheat_caller_address(swap);

    // Valid order cannot be pruned
    start_cheat_caller_address(swap, charlie());
    assert(sw_safe(swap).prune_stale_order(o_exp).is_err(), 'valid not prunable');
    stop_cheat_caller_address(swap);

    // 1. Expired
    set_ts(game, swap, SEASON_START + 1200);
    assert(!sw(swap).is_order_fillable(o_exp), 'expired not fillable');
    start_cheat_caller_address(swap, charlie());
    sw(swap).prune_stale_order(o_exp);
    stop_cheat_caller_address(swap);
    assert(sw(swap).get_order(o_exp).status == STATUS_CANCELLED, 'exp pruned');

    // 2. Balance dropped below offer_qty
    start_cheat_caller_address(game, alice());
    gd(game).safe_transfer_from(alice(), bob(), offer_id.into(), 1, array![].span());
    stop_cheat_caller_address(game);
    assert(!sw(swap).is_order_fillable(o_bal), 'low bal not fillable');
    start_cheat_caller_address(swap, charlie());
    sw(swap).prune_stale_order(o_bal);
    stop_cheat_caller_address(swap);
    assert(sw(swap).get_order(o_bal).status == STATUS_CANCELLED, 'bal pruned');

    // 3. Approval revoked
    approve_swap(game, alice(), swap, false);
    assert(!sw(swap).is_order_fillable(o_app), 'unapproved not fillable');
    start_cheat_caller_address(swap, charlie());
    sw(swap).prune_stale_order(o_app);
    stop_cheat_caller_address(swap);
    assert(sw(swap).get_order(o_app).status == STATUS_CANCELLED, 'app pruned');

    // 4. Re-approve, then advance to Day 50
    approve_swap(game, alice(), swap, true);
    set_ts(game, swap, SEASON_START + SEASON_DURATION_SECS);
    assert(!sw(swap).is_order_fillable(o_day50), 'day50 not fillable');
    start_cheat_caller_address(swap, charlie());
    sw(swap).prune_stale_order(o_day50);
    stop_cheat_caller_address(swap);
    assert(sw(swap).get_order(o_day50).status == STATUS_CANCELLED, 'day50 pruned');
}

#[test]
#[feature("safe_dispatcher")]
fn test_dual_overlisting_and_double_fill_replay() {
    let (game, swap) = deploy_stack();
    let offer_id = encode_badge_id(4, 0, 0);
    let want_id = encode_badge_id(4, 1, 0);
    seed_badge(game, alice(), offer_id, 1);
    seed_badge(game, bob(), want_id, 2);
    approve_swap(game, alice(), swap, true);
    approve_swap(game, bob(), swap, true);
    let rule = WantRule { tier: 4, project: 1, shape: 0 };

    start_cheat_caller_address(swap, alice());
    let o1 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
    let o2 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
    stop_cheat_caller_address(swap);

    start_cheat_caller_address(swap, bob());
    sw(swap).fill_order(o1, offer_id, 1, 1, want_id);
    // Double-fill replay of o1 fails
    assert(sw_safe(swap).fill_order(o1, offer_id, 1, 1, want_id).is_err(), 'double fill');
    // o2 fails cleanly inside ERC-1155 balance check
    assert(sw_safe(swap).fill_order(o2, offer_id, 1, 1, want_id).is_err(), 'overlist fill');
    // o2 is now stale and prunable
    sw(swap).prune_stale_order(o2);
    stop_cheat_caller_address(swap);
    assert(sw(swap).get_order(o2).status == STATUS_CANCELLED, 'o2 pruned');
}

#[test]
#[should_panic(expected: 'ReentrancyGuard: reentrant call')]
fn test_reentrancy_fill_order_blocked() {
    let (game, swap) = deploy_stack();
    let mal_cls = declare("MaliciousSwapReceiver").unwrap().contract_class();
    let (mal_addr, _) = mal_cls.deploy(@array![]).unwrap();

    let offer_id = encode_badge_id(5, 0, 0);
    let want_id = encode_badge_id(5, 1, 0);
    seed_badge(game, alice(), offer_id, 2);
    seed_badge(game, mal_addr, want_id, 2);
    approve_swap(game, alice(), swap, true);
    let rule = WantRule { tier: 5, project: 1, shape: 0 };

    start_cheat_caller_address(swap, alice());
    let o1 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
    stop_cheat_caller_address(swap);

    let setup = IMaliciousSetupDispatcher { contract_address: mal_addr };
    setup.configure(swap, game, 1, o1, offer_id, 1, 1, want_id);
    setup.execute_fill(o1, offer_id, 1, 1, want_id);
}

#[test]
#[should_panic(expected: 'ReentrancyGuard: reentrant call')]
fn test_reentrancy_cancel_order_blocked() {
    let (game, swap) = deploy_stack();
    let mal_cls = declare("MaliciousSwapReceiver").unwrap().contract_class();
    let (mal_addr, _) = mal_cls.deploy(@array![]).unwrap();

    let offer_id = encode_badge_id(5, 0, 0);
    let want_id = encode_badge_id(5, 1, 0);
    seed_badge(game, alice(), offer_id, 2);
    seed_badge(game, mal_addr, want_id, 2);
    approve_swap(game, alice(), swap, true);
    let rule = WantRule { tier: 5, project: 1, shape: 0 };

    start_cheat_caller_address(swap, alice());
    let o1 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
    stop_cheat_caller_address(swap);

    let setup = IMaliciousSetupDispatcher { contract_address: mal_addr };
    setup.configure(swap, game, 2, o1, offer_id, 1, 1, want_id);
    setup.execute_fill(o1, offer_id, 1, 1, want_id);
}

#[test]
#[should_panic(expected: 'ReentrancyGuard: reentrant call')]
fn test_reentrancy_create_order_blocked() {
    let (game, swap) = deploy_stack();
    let mal_cls = declare("MaliciousSwapReceiver").unwrap().contract_class();
    let (mal_addr, _) = mal_cls.deploy(@array![]).unwrap();

    let offer_id = encode_badge_id(5, 0, 0);
    let want_id = encode_badge_id(5, 1, 0);
    seed_badge(game, alice(), offer_id, 2);
    seed_badge(game, mal_addr, want_id, 2);
    approve_swap(game, alice(), swap, true);
    let rule = WantRule { tier: 5, project: 1, shape: 0 };

    start_cheat_caller_address(swap, alice());
    let o1 = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
    stop_cheat_caller_address(swap);

    let setup = IMaliciousSetupDispatcher { contract_address: mal_addr };
    setup.configure(swap, game, 3, o1, offer_id, 1, 1, want_id);
    setup.execute_fill(o1, offer_id, 1, 1, want_id);
}

#[test]
#[feature("safe_dispatcher")]
fn test_slippage_self_fill_and_day50_freeze_guards() {
    let (game, swap) = deploy_stack();
    let offer_id = encode_badge_id(3, 0, 0);
    let want_id = encode_badge_id(3, 1, 0);
    seed_badge(game, alice(), offer_id, 3);
    seed_badge(game, bob(), want_id, 3);
    approve_swap(game, alice(), swap, true);
    approve_swap(game, bob(), swap, true);
    let rule = WantRule { tier: 3, project: 1, shape: 0 };

    // Self-target OTC blocked
    start_cheat_caller_address(swap, alice());
    assert(
        sw_safe(swap).create_order(alice(), offer_id, 1, 1, array![rule].span(), 3600).is_err(),
        'self target',
    );
    let oid = sw(swap).create_order(zero_addr(), offer_id, 2, 1, array![rule].span(), 3600);
    // Self-fill blocked
    assert(sw_safe(swap).fill_order(oid, offer_id, 2, 1, want_id).is_err(), 'self fill');
    stop_cheat_caller_address(swap);

    // Slippage mismatches blocked
    start_cheat_caller_address(swap, bob());
    assert(sw_safe(swap).fill_order(oid, offer_id + 1, 2, 1, want_id).is_err(), 'bad offer id');
    assert(sw_safe(swap).fill_order(oid, offer_id, 1, 1, want_id).is_err(), 'bad offer qty');
    assert(sw_safe(swap).fill_order(oid, offer_id, 2, 2, want_id).is_err(), 'bad want qty');
    stop_cheat_caller_address(swap);

    // Expiry capped at season_end
    set_ts(game, swap, SEASON_START + SEASON_DURATION_SECS - 500);
    start_cheat_caller_address(swap, alice());
    let capped_oid = sw(swap)
        .create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), MAX_ORDER_DURATION_SECS);
    stop_cheat_caller_address(swap);
    assert(
        sw(swap).get_order(capped_oid).expiry == SEASON_START + SEASON_DURATION_SECS,
        'expiry capped',
    );

    // Testnet offset on Bob freezes fill inside LootShowcase
    start_cheat_caller_address(game, bob());
    gd(game).testnet_advance_days(50);
    stop_cheat_caller_address(game);
    start_cheat_caller_address(swap, bob());
    assert(sw_safe(swap).fill_order(capped_oid, offer_id, 1, 1, want_id).is_err(), 'bob day50');
    stop_cheat_caller_address(swap);

    // Global Day 50 blocks create_order & fill_order; cancel still allowed
    set_ts(game, swap, SEASON_START + SEASON_DURATION_SECS);
    start_cheat_caller_address(swap, alice());
    assert(
        sw_safe(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600).is_err(),
        'create day50',
    );
    sw(swap).cancel_order(capped_oid);
    stop_cheat_caller_address(swap);
    assert(sw(swap).get_order(capped_oid).status == STATUS_CANCELLED, 'cancel post day50');
}

#[test]
#[feature("safe_dispatcher")]
fn test_max_open_orders_cap_and_bounds() {
    let (game, swap) = deploy_stack();
    let offer_id = encode_badge_id(5, 0, 0);
    seed_badge(game, alice(), offer_id, 25);
    approve_swap(game, alice(), swap, true);
    let rule = WantRule { tier: 5, project: ANY_FILTER, shape: ANY_FILTER };

    // Unapproved maker blocked
    start_cheat_caller_address(swap, bob());
    seed_badge(game, bob(), offer_id, 5);
    assert(
        sw_safe(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600).is_err(),
        'unapproved',
    );
    stop_cheat_caller_address(swap);

    // Invalid bounds
    start_cheat_caller_address(swap, alice());
    assert(
        sw_safe(swap).create_order(zero_addr(), NUM_BADGE_IDS, 1, 1, array![rule].span(), 3600)
            .is_err(),
        'bad badge id',
    );
    assert(
        sw_safe(swap).create_order(zero_addr(), offer_id, 0, 1, array![rule].span(), 3600).is_err(),
        'zero offer qty',
    );
    assert(
        sw_safe(swap)
            .create_order(zero_addr(), offer_id, MAX_ORDER_QTY + 1, 1, array![rule].span(), 3600)
            .is_err(),
        'over offer qty',
    );
    assert(
        sw_safe(swap).create_order(zero_addr(), offer_id, 1, 0, array![rule].span(), 3600).is_err(),
        'zero want qty',
    );
    assert(
        sw_safe(swap)
            .create_order(zero_addr(), offer_id, 1, MAX_ORDER_QTY + 1, array![rule].span(), 3600)
            .is_err(),
        'over want qty',
    );
    assert(
        sw_safe(swap).create_order(zero_addr(), offer_id, 1, 1, array![].span(), 3600).is_err(),
        '0 rules',
    );
    assert(
        sw_safe(swap)
            .create_order(
                zero_addr(),
                offer_id,
                1,
                1,
                array![rule, rule, rule, rule, rule].span(),
                3600,
            )
            .is_err(),
        '5 rules',
    );
    assert(
        sw_safe(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 0).is_err(),
        '0 duration',
    );
    assert(
        sw_safe(swap)
            .create_order(
                zero_addr(), offer_id, 1, 1, array![rule].span(), MAX_ORDER_DURATION_SECS + 1,
            )
            .is_err(),
        'long duration',
    );
    assert(
        sw_safe(swap).create_order(zero_addr(), offer_id, 26, 1, array![rule].span(), 3600)
            .is_err(),
        'insufficient bal',
    );
    // Invalid want rules
    let bad_rules = array![
        WantRule { tier: 0, project: ANY_FILTER, shape: ANY_FILTER },
        WantRule { tier: 6, project: ANY_FILTER, shape: ANY_FILTER },
        WantRule { tier: 5, project: WILDCARD_PROJECT, shape: 0 },
        WantRule { tier: 5, project: 0, shape: WILDCARD_SHAPE },
        WantRule { tier: 5, project: 17, shape: ANY_FILTER },
        WantRule { tier: 5, project: ANY_FILTER, shape: 5 },
    ];
    let mut bi: usize = 0;
    while bi < bad_rules.len() {
        assert(
            sw_safe(swap)
                .create_order(zero_addr(), offer_id, 1, 1, array![*bad_rules.at(bi)].span(), 3600)
                .is_err(),
            'bad rule rejected',
        );
        bi += 1;
    }

    // Fill up to MAX_OPEN_ORDERS_PER_USER (20)
    let mut i: u32 = 0;
    let mut first_id: u64 = 0;
    while i < MAX_OPEN_ORDERS_PER_USER {
        let oid = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
        if i == 0 {
            first_id = oid;
        }
        i += 1;
    }
    assert(
        sw_safe(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600).is_err(),
        '21st blocked',
    );
    // Cancelling one frees a slot
    sw(swap).cancel_order(first_id);
    let _ = sw(swap).create_order(zero_addr(), offer_id, 1, 1, array![rule].span(), 3600);
    stop_cheat_caller_address(swap);
}

#[test]
#[fuzzer(runs: 64)]
fn fuzz_order_meta_and_rules_packing(
    offer_id_raw: u16,
    offer_qty: u32,
    want_qty: u32,
    expiry: u64,
    rules_count_raw: u8,
) {
    let offer_badge_id = offer_id_raw % NUM_BADGE_IDS;
    let want_rules_count = (rules_count_raw % 4) + 1;
    let meta = OrderMeta {
        offer_badge_id,
        offer_qty,
        want_qty,
        expiry,
        status: STATUS_OPEN,
        want_rules_count,
    };
    let unpacked = OrderMetaStorePacking::unpack(OrderMetaStorePacking::pack(meta));
    assert(unpacked == meta, 'fuzz meta roundtrip');

    let packed_rules = PackedWantRules {
        rule0: WantRule {
            tier: ((offer_id_raw % 5) + 1).try_into().unwrap(),
            project: (offer_id_raw % 16).try_into().unwrap(),
            shape: (offer_id_raw % 4).try_into().unwrap(),
        },
        rule1: WantRule {
            tier: ANY_FILTER,
            project: WILDCARD_PROJECT,
            shape: WILDCARD_SHAPE,
        },
        rule2: WantRule { tier: 1, project: ANY_FILTER, shape: 2 },
        rule3: WantRule { tier: ANY_FILTER, project: ANY_FILTER, shape: ANY_FILTER },
    };
    assert(
        PackedWantRulesStorePacking::unpack(PackedWantRulesStorePacking::pack(packed_rules))
            == packed_rules,
        'fuzz rules roundtrip',
    );
    assert(badge_matches_rule(offer_badge_id, packed_rules.rule3), 'wildcard matches all');
}
