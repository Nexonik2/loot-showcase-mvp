use starknet::ContractAddress;

pub const ANY_FILTER: u8 = 255;
pub const MAX_WANT_RULES: usize = 4;
pub const MAX_OPEN_ORDERS_PER_USER: u32 = 20;
pub const MAX_ORDER_QTY: u32 = 1000;
pub const MAX_ORDER_DURATION_SECS: u64 = 14 * 86400;
pub const MAX_PAGE_LIMIT: u64 = 50;

pub const STATUS_NONE: u8 = 0;
pub const STATUS_OPEN: u8 = 1;
pub const STATUS_FILLED: u8 = 2;
pub const STATUS_CANCELLED: u8 = 3;

const TWO_POW_8_U128: u128 = 0x100;
const TWO_POW_16_U128: u128 = 0x10000;
const TWO_POW_24_U128: u128 = 0x1000000;
const TWO_POW_32_U128: u128 = 0x100000000;
const TWO_POW_48_U128: u128 = 0x1000000000000;
const TWO_POW_64_U128: u128 = 0x10000000000000000;
const TWO_POW_72_U128: u128 = 0x1000000000000000000;

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct WantRule {
    pub tier: u8, // 1..=5 or ANY_FILTER (255)
    pub project: u8, // 0..=15, WILDCARD_PROJECT (16), or ANY_FILTER (255)
    pub shape: u8, // 0..=3, WILDCARD_SHAPE (4), or ANY_FILTER (255)
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct OrderMeta {
    pub offer_badge_id: u16,
    pub offer_qty: u32,
    pub want_qty: u32,
    pub expiry: u64,
    pub status: u8,
    pub want_rules_count: u8,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct PackedWantRules {
    pub rule0: WantRule,
    pub rule1: WantRule,
    pub rule2: WantRule,
    pub rule3: WantRule,
}

#[derive(Drop, Serde, PartialEq, Debug)]
pub struct OrderView {
    pub order_id: u64,
    pub maker: ContractAddress,
    pub taker: ContractAddress,
    pub offer_badge_id: u16,
    pub offer_qty: u32,
    pub want_qty: u32,
    pub want_rules: Array<WantRule>,
    pub expiry: u64,
    pub status: u8,
    pub is_fillable: bool,
}

pub fn empty_want_rule() -> WantRule {
    WantRule { tier: ANY_FILTER, project: ANY_FILTER, shape: ANY_FILTER }
}

pub fn empty_packed_rules() -> PackedWantRules {
    PackedWantRules {
        rule0: empty_want_rule(),
        rule1: empty_want_rule(),
        rule2: empty_want_rule(),
        rule3: empty_want_rule(),
    }
}

pub fn validate_want_rule(rule: WantRule) {
    let valid_tier = (rule.tier >= 1 && rule.tier <= 5) || rule.tier == ANY_FILTER;
    assert(valid_tier, 'Invalid want rule');

    if rule.project == crate::types::WILDCARD_PROJECT
        || rule.shape == crate::types::WILDCARD_SHAPE {
        assert(
            rule.project == crate::types::WILDCARD_PROJECT
                && rule.shape == crate::types::WILDCARD_SHAPE,
            'Invalid want rule',
        );
    } else {
        let valid_project = rule.project < crate::types::NUM_PROJECTS
            || rule.project == ANY_FILTER;
        let valid_shape = rule.shape < crate::types::NUM_SHAPES || rule.shape == ANY_FILTER;
        assert(valid_project && valid_shape, 'Invalid want rule');
    }
}

pub fn badge_matches_rule(badge_id: u16, rule: WantRule) -> bool {
    let (tier, project, shape) = crate::types::decode_badge_id(badge_id);
    (rule.tier == ANY_FILTER || rule.tier == tier)
        && (rule.project == ANY_FILTER || rule.project == project)
        && (rule.shape == ANY_FILTER || rule.shape == shape)
}

pub fn matches_any_want_rule(
    badge_id: u16, packed: PackedWantRules, count: u8,
) -> bool {
    if count >= 1 && badge_matches_rule(badge_id, packed.rule0) {
        return true;
    }
    if count >= 2 && badge_matches_rule(badge_id, packed.rule1) {
        return true;
    }
    if count >= 3 && badge_matches_rule(badge_id, packed.rule2) {
        return true;
    }
    if count >= 4 && badge_matches_rule(badge_id, packed.rule3) {
        return true;
    }
    false
}

pub fn pack_want_rules_span(rules: Span<WantRule>) -> PackedWantRules {
    let len = rules.len();
    PackedWantRules {
        rule0: if len >= 1 { *rules.at(0) } else { empty_want_rule() },
        rule1: if len >= 2 { *rules.at(1) } else { empty_want_rule() },
        rule2: if len >= 3 { *rules.at(2) } else { empty_want_rule() },
        rule3: if len >= 4 { *rules.at(3) } else { empty_want_rule() },
    }
}

pub fn unpack_want_rules_array(packed: PackedWantRules, count: u8) -> Array<WantRule> {
    let mut out: Array<WantRule> = array![];
    if count >= 1 {
        out.append(packed.rule0);
    }
    if count >= 2 {
        out.append(packed.rule1);
    }
    if count >= 3 {
        out.append(packed.rule2);
    }
    if count >= 4 {
        out.append(packed.rule3);
    }
    out
}

fn pack_rule_bits(rule: WantRule) -> u128 {
    rule.tier.into()
        + rule.project.into() * TWO_POW_8_U128
        + rule.shape.into() * TWO_POW_16_U128
}

fn unpack_rule_bits(bits: u128) -> WantRule {
    let d8: NonZero<u128> = TWO_POW_8_U128.try_into().unwrap();
    let (q1, tier) = core::traits::DivRem::div_rem(bits, d8);
    let (shape, project) = core::traits::DivRem::div_rem(q1, d8);
    WantRule {
        tier: tier.try_into().unwrap(),
        project: project.try_into().unwrap(),
        shape: shape.try_into().unwrap(),
    }
}

pub impl OrderMetaStorePacking of starknet::storage_access::StorePacking<OrderMeta, felt252> {
    fn pack(value: OrderMeta) -> felt252 {
        let low: u128 = value.offer_badge_id.into()
            + value.offer_qty.into() * TWO_POW_16_U128
            + value.want_qty.into() * TWO_POW_48_U128;
        let high: u128 = value.expiry.into()
            + value.status.into() * TWO_POW_64_U128
            + value.want_rules_count.into() * TWO_POW_72_U128;
        u256 { low, high }.try_into().unwrap()
    }

    fn unpack(value: felt252) -> OrderMeta {
        let u: u256 = value.into();
        let d8: NonZero<u128> = TWO_POW_8_U128.try_into().unwrap();
        let d16: NonZero<u128> = TWO_POW_16_U128.try_into().unwrap();
        let d32: NonZero<u128> = TWO_POW_32_U128.try_into().unwrap();
        let d64: NonZero<u128> = TWO_POW_64_U128.try_into().unwrap();

        let (lo1, offer_badge_id) = core::traits::DivRem::div_rem(u.low, d16);
        let (want_qty, offer_qty) = core::traits::DivRem::div_rem(lo1, d32);

        let (hi1, expiry) = core::traits::DivRem::div_rem(u.high, d64);
        let (want_rules_count, status) = core::traits::DivRem::div_rem(hi1, d8);

        OrderMeta {
            offer_badge_id: offer_badge_id.try_into().unwrap(),
            offer_qty: offer_qty.try_into().unwrap(),
            want_qty: want_qty.try_into().unwrap(),
            expiry: expiry.try_into().unwrap(),
            status: status.try_into().unwrap(),
            want_rules_count: want_rules_count.try_into().unwrap(),
        }
    }
}

pub impl PackedWantRulesStorePacking of starknet::storage_access::StorePacking<
    PackedWantRules, felt252,
> {
    fn pack(value: PackedWantRules) -> felt252 {
        let mut packed: u128 = pack_rule_bits(value.rule0);
        let mut shift: u128 = TWO_POW_24_U128;
        packed += pack_rule_bits(value.rule1) * shift;
        shift *= TWO_POW_24_U128;
        packed += pack_rule_bits(value.rule2) * shift;
        shift *= TWO_POW_24_U128;
        packed += pack_rule_bits(value.rule3) * shift;
        packed.into()
    }

    fn unpack(value: felt252) -> PackedWantRules {
        let raw: u128 = value.try_into().unwrap();
        let d24: NonZero<u128> = TWO_POW_24_U128.try_into().unwrap();
        let (q1, r0) = core::traits::DivRem::div_rem(raw, d24);
        let (q2, r1) = core::traits::DivRem::div_rem(q1, d24);
        let (r3, r2) = core::traits::DivRem::div_rem(q2, d24);
        PackedWantRules {
            rule0: unpack_rule_bits(r0),
            rule1: unpack_rule_bits(r1),
            rule2: unpack_rule_bits(r2),
            rule3: unpack_rule_bits(r3),
        }
    }
}

#[starknet::interface]
pub trait IBadgeSwap<TContractState> {
    fn get_config(self: @TContractState) -> (ContractAddress, u64, u64, u32);
    fn get_order(self: @TContractState, order_id: u64) -> OrderView;
    fn get_active_orders(
        self: @TContractState, offset: u64, limit: u64,
    ) -> (Array<OrderView>, u64);
    fn get_user_orders(self: @TContractState, user: ContractAddress) -> Array<OrderView>;
    fn get_incoming_offers(
        self: @TContractState, taker: ContractAddress, offset: u32, limit: u32,
    ) -> (Array<OrderView>, u32);
    fn is_order_fillable(self: @TContractState, order_id: u64) -> bool;

    fn create_order(
        ref self: TContractState,
        taker: ContractAddress,
        offer_badge_id: u16,
        offer_qty: u32,
        want_qty: u32,
        want_rules: Span<WantRule>,
        duration_secs: u64,
    ) -> u64;
    fn fill_order(
        ref self: TContractState,
        order_id: u64,
        expected_offer_id: u16,
        expected_offer_qty: u32,
        expected_want_qty: u32,
        taker_badge_id: u16,
    );
    fn cancel_order(ref self: TContractState, order_id: u64);
    fn prune_stale_order(ref self: TContractState, order_id: u64);
}

#[starknet::contract]
pub mod BadgeSwap {
    use core::num::traits::Zero;
    use starknet::storage::{
        Map, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_block_timestamp, get_caller_address, get_contract_address};
    use crate::loot_showcase::{ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait};
    use crate::types::NUM_BADGE_IDS;
    use super::{
        MAX_OPEN_ORDERS_PER_USER, MAX_ORDER_DURATION_SECS, MAX_ORDER_QTY, MAX_PAGE_LIMIT,
        MAX_WANT_RULES, OrderMeta, OrderView, PackedWantRules, STATUS_CANCELLED, STATUS_FILLED,
        STATUS_NONE, STATUS_OPEN, WantRule, matches_any_want_rule, pack_want_rules_span,
        unpack_want_rules_array, validate_want_rule,
    };

    #[storage]
    struct Storage {
        loot_showcase: ContractAddress,
        season_start_timestamp: u64,
        season_end_timestamp: u64,
        reentrancy_locked: bool,
        next_order_id: u64,
        order_makers: Map<u64, ContractAddress>,
        order_takers: Map<u64, ContractAddress>,
        order_metas: Map<u64, OrderMeta>,
        order_rules: Map<u64, PackedWantRules>,
        // Global O(1) swap-and-pop active order index (1-based positions; 0 = absent)
        active_order_count: u64,
        active_order_ids: Map<u64, u64>,
        active_order_pos: Map<u64, u64>,
        // Per-maker O(1) swap-and-pop open order index
        user_open_order_count: Map<ContractAddress, u32>,
        user_open_orders: Map<(ContractAddress, u32), u64>,
        user_open_order_pos: Map<u64, u32>,
        // Per-taker (Direct OTC) O(1) swap-and-pop open order index
        taker_open_order_count: Map<ContractAddress, u32>,
        taker_open_orders: Map<(ContractAddress, u32), u64>,
        taker_open_order_pos: Map<u64, u32>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        OrderCreated: OrderCreated,
        OrderFilled: OrderFilled,
        OrderCancelled: OrderCancelled,
    }

    #[derive(Drop, starknet::Event)]
    pub struct OrderCreated {
        #[key]
        pub order_id: u64,
        #[key]
        pub maker: ContractAddress,
        #[key]
        pub taker: ContractAddress,
        pub offer_badge_id: u16,
        pub offer_qty: u32,
        pub want_qty: u32,
        pub expiry: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct OrderFilled {
        #[key]
        pub order_id: u64,
        #[key]
        pub maker: ContractAddress,
        #[key]
        pub taker: ContractAddress,
        pub offer_badge_id: u16,
        pub offer_qty: u32,
        pub taker_badge_id: u16,
        pub want_qty: u32,
    }

    #[derive(Drop, starknet::Event)]
    pub struct OrderCancelled {
        #[key]
        pub order_id: u64,
        #[key]
        pub maker: ContractAddress,
        pub pruned: bool,
    }

    #[constructor]
    fn constructor(ref self: ContractState, loot_showcase: ContractAddress) {
        assert(!loot_showcase.is_zero(), 'Invalid showcase address');
        let (season_start, season_end, _, _) = ILootShowcaseDispatcher {
            contract_address: loot_showcase,
        }
            .get_season_info();
        self.loot_showcase.write(loot_showcase);
        self.season_start_timestamp.write(season_start);
        self.season_end_timestamp.write(season_end);
        self.reentrancy_locked.write(false);
        self.next_order_id.write(1);
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn acquire_reentrancy_lock(ref self: ContractState) {
            assert(!self.reentrancy_locked.read(), 'ReentrancyGuard: reentrant call');
            self.reentrancy_locked.write(true);
        }

        fn release_reentrancy_lock(ref self: ContractState) {
            self.reentrancy_locked.write(false);
        }

        fn check_order_fillable(
            self: @ContractState, maker: ContractAddress, meta: OrderMeta,
        ) -> bool {
            if meta.status != STATUS_OPEN {
                return false;
            }
            let now = get_block_timestamp();
            if now < self.season_start_timestamp.read()
                || now >= self.season_end_timestamp.read()
                || now >= meta.expiry {
                return false;
            }
            let showcase = ILootShowcaseDispatcher {
                contract_address: self.loot_showcase.read(),
            };
            if !showcase.is_approved_for_all(maker, get_contract_address()) {
                return false;
            }
            showcase.balance_of(maker, meta.offer_badge_id.into()) >= meta.offer_qty.into()
        }

        fn build_order_view(self: @ContractState, order_id: u64) -> OrderView {
            let meta = self.order_metas.read(order_id);
            if meta.status == STATUS_NONE {
                return OrderView {
                    order_id,
                    maker: Zero::zero(),
                    taker: Zero::zero(),
                    offer_badge_id: 0,
                    offer_qty: 0,
                    want_qty: 0,
                    want_rules: array![],
                    expiry: 0,
                    status: STATUS_NONE,
                    is_fillable: false,
                };
            }
            let maker = self.order_makers.read(order_id);
            let taker = self.order_takers.read(order_id);
            let packed = self.order_rules.read(order_id);
            OrderView {
                order_id,
                maker,
                taker,
                offer_badge_id: meta.offer_badge_id,
                offer_qty: meta.offer_qty,
                want_qty: meta.want_qty,
                want_rules: unpack_want_rules_array(packed, meta.want_rules_count),
                expiry: meta.expiry,
                status: meta.status,
                is_fillable: self.check_order_fillable(maker, meta),
            }
        }

        fn add_to_indices(
            ref self: ContractState,
            order_id: u64,
            maker: ContractAddress,
            taker: ContractAddress,
        ) {
            // Global active index
            let global_idx = self.active_order_count.read();
            self.active_order_ids.write(global_idx, order_id);
            self.active_order_pos.write(order_id, global_idx + 1);
            self.active_order_count.write(global_idx + 1);

            // Maker open index
            let user_idx = self.user_open_order_count.read(maker);
            self.user_open_orders.write((maker, user_idx), order_id);
            self.user_open_order_pos.write(order_id, user_idx + 1);
            self.user_open_order_count.write(maker, user_idx + 1);

            // Optional Direct OTC taker open index
            if !taker.is_zero() {
                let taker_idx = self.taker_open_order_count.read(taker);
                self.taker_open_orders.write((taker, taker_idx), order_id);
                self.taker_open_order_pos.write(order_id, taker_idx + 1);
                self.taker_open_order_count.write(taker, taker_idx + 1);
            }
        }

        fn remove_from_indices(
            ref self: ContractState,
            order_id: u64,
            maker: ContractAddress,
            taker: ContractAddress,
        ) {
            // Global active index swap-and-pop
            let g_pos = self.active_order_pos.read(order_id);
            if g_pos > 0 {
                let g_idx = g_pos - 1;
                let g_last_idx = self.active_order_count.read() - 1;
                if g_idx != g_last_idx {
                    let last_id = self.active_order_ids.read(g_last_idx);
                    self.active_order_ids.write(g_idx, last_id);
                    self.active_order_pos.write(last_id, g_idx + 1);
                }
                self.active_order_ids.write(g_last_idx, 0);
                self.active_order_pos.write(order_id, 0);
                self.active_order_count.write(g_last_idx);
            }

            // Maker open index swap-and-pop
            let u_pos = self.user_open_order_pos.read(order_id);
            if u_pos > 0 {
                let u_idx = u_pos - 1;
                let u_last_idx = self.user_open_order_count.read(maker) - 1;
                if u_idx != u_last_idx {
                    let last_id = self.user_open_orders.read((maker, u_last_idx));
                    self.user_open_orders.write((maker, u_idx), last_id);
                    self.user_open_order_pos.write(last_id, u_idx + 1);
                }
                self.user_open_orders.write((maker, u_last_idx), 0);
                self.user_open_order_pos.write(order_id, 0);
                self.user_open_order_count.write(maker, u_last_idx);
            }

            // Direct OTC taker open index swap-and-pop
            if !taker.is_zero() {
                let t_pos = self.taker_open_order_pos.read(order_id);
                if t_pos > 0 {
                    let t_idx = t_pos - 1;
                    let t_last_idx = self.taker_open_order_count.read(taker) - 1;
                    if t_idx != t_last_idx {
                        let last_id = self.taker_open_orders.read((taker, t_last_idx));
                        self.taker_open_orders.write((taker, t_idx), last_id);
                        self.taker_open_order_pos.write(last_id, t_idx + 1);
                    }
                    self.taker_open_orders.write((taker, t_last_idx), 0);
                    self.taker_open_order_pos.write(order_id, 0);
                    self.taker_open_order_count.write(taker, t_last_idx);
                }
            }
        }
    }

    #[abi(embed_v0)]
    impl BadgeSwapImpl of super::IBadgeSwap<ContractState> {
        fn get_config(self: @ContractState) -> (ContractAddress, u64, u64, u32) {
            (
                self.loot_showcase.read(),
                self.season_start_timestamp.read(),
                self.season_end_timestamp.read(),
                MAX_OPEN_ORDERS_PER_USER,
            )
        }

        fn get_order(self: @ContractState, order_id: u64) -> OrderView {
            self.build_order_view(order_id)
        }

        fn get_active_orders(
            self: @ContractState, offset: u64, limit: u64,
        ) -> (Array<OrderView>, u64) {
            let total = self.active_order_count.read();
            let capped_limit = if limit > MAX_PAGE_LIMIT { MAX_PAGE_LIMIT } else { limit };
            let mut out: Array<OrderView> = array![];
            if offset >= total || capped_limit == 0 {
                return (out, total);
            }
            let end = if offset + capped_limit > total { total } else { offset + capped_limit };
            let mut i = offset;
            while i < end {
                let order_id = self.active_order_ids.read(i);
                out.append(self.build_order_view(order_id));
                i += 1;
            }
            (out, total)
        }

        fn get_user_orders(self: @ContractState, user: ContractAddress) -> Array<OrderView> {
            let count = self.user_open_order_count.read(user);
            let mut out: Array<OrderView> = array![];
            let mut i: u32 = 0;
            while i < count {
                let order_id = self.user_open_orders.read((user, i));
                out.append(self.build_order_view(order_id));
                i += 1;
            }
            out
        }

        fn get_incoming_offers(
            self: @ContractState, taker: ContractAddress, offset: u32, limit: u32,
        ) -> (Array<OrderView>, u32) {
            let total = self.taker_open_order_count.read(taker);
            let max_limit_u32: u32 = MAX_PAGE_LIMIT.try_into().unwrap();
            let capped_limit = if limit > max_limit_u32 { max_limit_u32 } else { limit };
            let mut out: Array<OrderView> = array![];
            if offset >= total || capped_limit == 0 {
                return (out, total);
            }
            let end = if offset + capped_limit > total { total } else { offset + capped_limit };
            let mut i = offset;
            while i < end {
                let order_id = self.taker_open_orders.read((taker, i));
                out.append(self.build_order_view(order_id));
                i += 1;
            }
            (out, total)
        }

        fn is_order_fillable(self: @ContractState, order_id: u64) -> bool {
            let meta = self.order_metas.read(order_id);
            if meta.status == STATUS_NONE {
                return false;
            }
            let maker = self.order_makers.read(order_id);
            self.check_order_fillable(maker, meta)
        }

        fn create_order(
            ref self: ContractState,
            taker: ContractAddress,
            offer_badge_id: u16,
            offer_qty: u32,
            want_qty: u32,
            want_rules: Span<WantRule>,
            duration_secs: u64,
        ) -> u64 {
            self.acquire_reentrancy_lock();
            let maker = get_caller_address();
            let now = get_block_timestamp();
            let season_end = self.season_end_timestamp.read();
            assert(now >= self.season_start_timestamp.read() && now < season_end, 'Badge trading closed');
            assert(offer_badge_id < NUM_BADGE_IDS, 'Invalid badge id');
            assert(offer_qty > 0 && offer_qty <= MAX_ORDER_QTY, 'Invalid offer quantity');
            assert(want_qty > 0 && want_qty <= MAX_ORDER_QTY, 'Invalid want quantity');
            assert(
                want_rules.len() >= 1 && want_rules.len() <= MAX_WANT_RULES,
                'Invalid want rules count',
            );
            let mut r: usize = 0;
            while r < want_rules.len() {
                validate_want_rule(*want_rules.at(r));
                r += 1;
            }
            assert(taker != maker, 'Cannot target self');
            assert(duration_secs > 0 && duration_secs <= MAX_ORDER_DURATION_SECS, 'Invalid duration');

            let raw_expiry = now + duration_secs;
            let expiry = if raw_expiry > season_end { season_end } else { raw_expiry };
            assert(expiry > now, 'Badge trading closed');
            assert(
                self.user_open_order_count.read(maker) < MAX_OPEN_ORDERS_PER_USER,
                'Max open orders reached',
            );

            let showcase = ILootShowcaseDispatcher {
                contract_address: self.loot_showcase.read(),
            };
            assert(
                showcase.is_approved_for_all(maker, get_contract_address()),
                'Swap contract not approved',
            );
            assert(
                showcase.balance_of(maker, offer_badge_id.into()) >= offer_qty.into(),
                'Insufficient badge balance',
            );

            let order_id = self.next_order_id.read();
            self.next_order_id.write(order_id + 1);

            let meta = OrderMeta {
                offer_badge_id,
                offer_qty,
                want_qty,
                expiry,
                status: STATUS_OPEN,
                want_rules_count: want_rules.len().try_into().unwrap(),
            };
            let packed_rules = pack_want_rules_span(want_rules);

            self.order_makers.write(order_id, maker);
            self.order_takers.write(order_id, taker);
            self.order_metas.write(order_id, meta);
            self.order_rules.write(order_id, packed_rules);
            self.add_to_indices(order_id, maker, taker);

            self
                .emit(
                    OrderCreated {
                        order_id, maker, taker, offer_badge_id, offer_qty, want_qty, expiry,
                    },
                );
            self.release_reentrancy_lock();
            order_id
        }

        fn fill_order(
            ref self: ContractState,
            order_id: u64,
            expected_offer_id: u16,
            expected_offer_qty: u32,
            expected_want_qty: u32,
            taker_badge_id: u16,
        ) {
            self.acquire_reentrancy_lock();
            let mut meta = self.order_metas.read(order_id);
            assert(meta.status == STATUS_OPEN, 'Order not open');
            let now = get_block_timestamp();
            assert(now < self.season_end_timestamp.read(), 'Badge trading closed');
            assert(now < meta.expiry, 'Order expired');

            let caller = get_caller_address();
            let maker = self.order_makers.read(order_id);
            let designated_taker = self.order_takers.read(order_id);
            assert(caller != maker, 'Cannot fill own order');
            if !designated_taker.is_zero() {
                assert(caller == designated_taker, 'Not designated taker');
            }
            assert(meta.offer_badge_id == expected_offer_id, 'Offer badge mismatch');
            assert(meta.offer_qty == expected_offer_qty, 'Offer quantity mismatch');
            assert(meta.want_qty == expected_want_qty, 'Want quantity mismatch');
            assert(taker_badge_id < NUM_BADGE_IDS, 'Invalid badge id');
            let packed_rules = self.order_rules.read(order_id);
            assert(
                matches_any_want_rule(taker_badge_id, packed_rules, meta.want_rules_count),
                'Badge does not match criteria',
            );

            // Checks-Effects-Interactions: mark FILLED and remove from indices BEFORE transfers
            meta.status = STATUS_FILLED;
            self.order_metas.write(order_id, meta);
            self.remove_from_indices(order_id, maker, designated_taker);

            self
                .emit(
                    OrderFilled {
                        order_id,
                        maker,
                        taker: caller,
                        offer_badge_id: meta.offer_badge_id,
                        offer_qty: meta.offer_qty,
                        taker_badge_id,
                        want_qty: meta.want_qty,
                    },
                );

            let showcase = ILootShowcaseDispatcher {
                contract_address: self.loot_showcase.read(),
            };
            showcase
                .safe_transfer_from(
                    maker,
                    caller,
                    meta.offer_badge_id.into(),
                    meta.offer_qty.into(),
                    array![].span(),
                );
            showcase
                .safe_transfer_from(
                    caller,
                    maker,
                    taker_badge_id.into(),
                    meta.want_qty.into(),
                    array![].span(),
                );

            self.release_reentrancy_lock();
        }

        fn cancel_order(ref self: ContractState, order_id: u64) {
            self.acquire_reentrancy_lock();
            let mut meta = self.order_metas.read(order_id);
            assert(meta.status == STATUS_OPEN, 'Order not open');
            let maker = self.order_makers.read(order_id);
            assert(get_caller_address() == maker, 'Only maker can cancel');

            let taker = self.order_takers.read(order_id);
            meta.status = STATUS_CANCELLED;
            self.order_metas.write(order_id, meta);
            self.remove_from_indices(order_id, maker, taker);

            self.emit(OrderCancelled { order_id, maker, pruned: false });
            self.release_reentrancy_lock();
        }

        fn prune_stale_order(ref self: ContractState, order_id: u64) {
            self.acquire_reentrancy_lock();
            let mut meta = self.order_metas.read(order_id);
            assert(meta.status == STATUS_OPEN, 'Order not open');
            let maker = self.order_makers.read(order_id);
            assert(!self.check_order_fillable(maker, meta), 'Order is still valid');

            let taker = self.order_takers.read(order_id);
            meta.status = STATUS_CANCELLED;
            self.order_metas.write(order_id, meta);
            self.remove_from_indices(order_id, maker, taker);

            self.emit(OrderCancelled { order_id, maker, pruned: true });
            self.release_reentrancy_lock();
        }
    }
}
