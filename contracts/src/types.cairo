use core::panic_with_felt252;
use core::traits::DivRem;
use starknet::storage_access::StorePacking;

pub const NUM_PROJECTS: u8 = 16;
pub const NUM_SHAPES: u8 = 4;
pub const WILDCARD_PROJECT: u8 = 16;
pub const WILDCARD_SHAPE: u8 = 4;
pub const NONE_BIAS: u8 = 255;
pub const NUM_BADGE_IDS: u16 = 325;
pub const MAX_BATCH_SIZE: u32 = 20;

pub const PACK_EXPLORER: u8 = 0;
pub const PACK_ADVENTURER: u8 = 1;
pub const PACK_DEGEN: u8 = 2;

pub const SEASON_DAYS: u8 = 50;
pub const POST_SEASON_DAYS: u8 = 7;
pub const CALENDAR_DAYS: u8 = 40;
pub const SECONDS_PER_DAY: u64 = 86400;
pub const SEASON_DURATION_SECS: u64 = 50 * 86400;
pub const POST_SEASON_DURATION_SECS: u64 = 7 * 86400;
pub const DEFAULT_HOLDER_MULT_BPS: u16 = 10000;
pub const HOLDER_MULT_CAP_BPS: u16 = 20000;
pub const BASE_FAUCET_INK: u64 = 300;
pub const LATE_CATCHUP_STEP_BPS: u16 = 500;
pub const LATE_CATCHUP_CAP_BPS: u16 = 10000;
pub const LATE_CATCHUP_WARMUP_CHECKINS: u8 = 2;
pub const LATE_CATCHUP_DURATION_CHECKINS: u8 = 10;
pub const LATE_CATCHUP_TOTAL_CAP_BPS: u16 = 20000;
pub const MAX_STARTER_INK: u64 = 10000;
pub const MAX_STARTER_PACKS: u32 = 20;

const TWO_POW_8_U128: u128 = 0x100;
const TWO_POW_11_U128: u128 = 0x800;
const TWO_POW_16_U128: u128 = 0x10000;
const TWO_POW_32_U128: u128 = 0x100000000;
const TWO_POW_40_U128: u128 = 0x10000000000;
const TWO_POW_48_U128: u128 = 0x1000000000000;
const TWO_POW_64_U128: u128 = 0x10000000000000000;

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct PlayerState {
    pub ink_balance: u64,
    pub last_claim_day: u8,
    pub current_streak: u8,
    pub holder_mult_bps: u16,
    pub calendar_boost_pct: u8,
    pub first_claim_day: u8,
    pub total_checkins: u8,
    pub calendar_claimed_mask: u64,
    pub shiny: bool,
    pub aligned: bool,
    pub showcase_minted: bool,
    pub starknet_aligned: bool,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct ShowcaseSlot {
    pub tier: u8, // 0 = empty, 1..5 = inscribed badge tier
    pub project: u8, // 0..15
    pub shape: u8, // 0..3
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct ShowcaseGrid {
    pub slot1: ShowcaseSlot,
    pub slot2: ShowcaseSlot,
    pub slot3: ShowcaseSlot,
    pub slot4: ShowcaseSlot,
    pub slot5: ShowcaseSlot,
    pub slot6: ShowcaseSlot,
    pub slot7: ShowcaseSlot,
    pub slot8: ShowcaseSlot,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct PackStash {
    pub explorer_packs: u32,
    pub adventurer_packs: u32,
    pub degen_packs: u32,
    pub explorer_nonce: u32,
    pub adventurer_nonce: u32,
    pub degen_nonce: u32,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct PendingPackCommit {
    pub commit_id: u64,
    pub commit_block: u64,
    pub pack_type: u8,
    pub count: u32,
    pub bias: u8,
    pub base_nonce: u32,
}

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct PendingForgeCommit {
    pub commit_id: u64,
    pub commit_block: u64,
    pub recipe_count: u8,
    pub base_nonce: u64,
}

pub fn empty_pending_pack_commit() -> PendingPackCommit {
    PendingPackCommit {
        commit_id: 0,
        commit_block: 0,
        pack_type: 0,
        count: 0,
        bias: 0,
        base_nonce: 0,
    }
}

pub fn empty_pending_forge_commit() -> PendingForgeCommit {
    PendingForgeCommit { commit_id: 0, commit_block: 0, recipe_count: 0, base_nonce: 0 }
}

pub fn default_player_state() -> PlayerState {
    PlayerState {
        ink_balance: 0,
        last_claim_day: 0,
        current_streak: 0,
        holder_mult_bps: DEFAULT_HOLDER_MULT_BPS,
        calendar_boost_pct: 0,
        first_claim_day: 0,
        total_checkins: 0,
        calendar_claimed_mask: 0,
        shiny: false,
        aligned: false,
        showcase_minted: false,
        starknet_aligned: false,
    }
}

pub fn empty_slot() -> ShowcaseSlot {
    ShowcaseSlot { tier: 0, project: 0, shape: 0 }
}

pub fn empty_showcase_grid() -> ShowcaseGrid {
    ShowcaseGrid {
        slot1: empty_slot(),
        slot2: empty_slot(),
        slot3: empty_slot(),
        slot4: empty_slot(),
        slot5: empty_slot(),
        slot6: empty_slot(),
        slot7: empty_slot(),
        slot8: empty_slot(),
    }
}

/// Computes the next Season-week rolling streak counter (Week 1 = Days 1..7, Week 2 = Days 8..14, ...).
pub fn compute_next_season_week_streak(current_streak: u8, last_claim_day: u8, day: u8) -> u8 {
    if last_claim_day == 0 {
        return 1;
    }
    let prev_week = (last_claim_day - 1) / 7;
    let cur_week = (day - 1) / 7;
    if cur_week != prev_week || current_streak >= 7 {
        1
    } else {
        current_streak + 1
    }
}

pub fn effective_holder_bps(state: PlayerState) -> u16 {
    if state.holder_mult_bps == 0 {
        DEFAULT_HOLDER_MULT_BPS
    } else {
        state.holder_mult_bps
    }
}

/// Combines EVM + Starknet holder multipliers commutatively, capped at 2.00x (20000 bps).
pub fn combine_holder_mult_bps(current_bps: u16, incoming_bps: u16) -> u16 {
    let base: u32 = if current_bps < DEFAULT_HOLDER_MULT_BPS {
        DEFAULT_HOLDER_MULT_BPS.into()
    } else {
        current_bps.into()
    };
    let bonus: u32 = if incoming_bps > DEFAULT_HOLDER_MULT_BPS {
        (incoming_bps - DEFAULT_HOLDER_MULT_BPS).into()
    } else {
        0
    };
    let sum = base + bonus;
    if sum > HOLDER_MULT_CAP_BPS.into() {
        HOLDER_MULT_CAP_BPS
    } else {
        sum.try_into().unwrap()
    }
}

/// Computes effective faucet holder multiplier including warmup-bounded late-joiner catch-up.
/// Mirrors `monte-carlo/sim/engine.py::compute_effective_holder_mult_bps` (`CATCHUP_WARMUP_BOUNDED`).
pub fn compute_effective_faucet_holder_bps(
    holder_bps: u16, first_claim_day: u8, checkins_after: u8,
) -> u16 {
    let base: u32 = if holder_bps < DEFAULT_HOLDER_MULT_BPS {
        DEFAULT_HOLDER_MULT_BPS.into()
    } else {
        holder_bps.into()
    };
    if first_claim_day <= 1
        || checkins_after < LATE_CATCHUP_WARMUP_CHECKINS
        || checkins_after >= LATE_CATCHUP_WARMUP_CHECKINS + LATE_CATCHUP_DURATION_CHECKINS {
        return base.try_into().unwrap();
    }
    let steps: u32 = (first_claim_day - 1).into();
    let raw_bonus: u32 = steps * LATE_CATCHUP_STEP_BPS.into();
    let bonus: u32 = if raw_bonus > LATE_CATCHUP_CAP_BPS.into() {
        LATE_CATCHUP_CAP_BPS.into()
    } else {
        raw_bonus
    };
    let combined: u32 = base + bonus;
    let ceiling: u32 = if base > LATE_CATCHUP_TOTAL_CAP_BPS.into() {
        base
    } else {
        LATE_CATCHUP_TOTAL_CAP_BPS.into()
    };
    if combined > ceiling {
        ceiling.try_into().unwrap()
    } else {
        combined.try_into().unwrap()
    }
}

pub fn get_pack_cost(pack_type: u8) -> u64 {
    if pack_type == PACK_EXPLORER {
        200
    } else if pack_type == PACK_ADVENTURER {
        400
    } else if pack_type == PACK_DEGEN {
        800
    } else {
        panic_with_felt252('Invalid pack type')
    }
}

pub fn get_forge_cost(source_tier: u8) -> u64 {
    assert(source_tier >= 2 && source_tier <= 5, 'Invalid forge tier');
    (5_u64 - source_tier.into()) * 110_u64
}

pub fn get_inscribe_cost(tier: u8) -> u64 {
    assert(tier >= 1 && tier <= 5, 'Invalid badge tier');
    (6_u64 - tier.into()) * 10_u64
}

pub fn get_base_tier_yield(tier: u8) -> u64 {
    if tier == 1 {
        35
    } else if tier == 2 {
        20
    } else if tier == 3 {
        10
    } else if tier == 4 {
        5
    } else if tier == 5 {
        2
    } else {
        0
    }
}

pub fn is_wildcard_id(badge_id: u16) -> bool {
    badge_id >= 320 && badge_id < NUM_BADGE_IDS
}

pub fn encode_badge_id(tier: u8, project: u8, shape: u8) -> u16 {
    assert(tier >= 1 && tier <= 5, 'Invalid badge tier');
    if project == WILDCARD_PROJECT || shape == WILDCARD_SHAPE {
        return 320 + (tier - 1).into();
    }
    assert(project < NUM_PROJECTS, 'Invalid project id');
    assert(shape < NUM_SHAPES, 'Invalid shape id');
    (tier - 1).into() * 64 + project.into() * 4 + shape.into()
}

pub fn decode_badge_id(badge_id: u16) -> (u8, u8, u8) {
    assert(badge_id < NUM_BADGE_IDS, 'Invalid badge id');
    if badge_id >= 320 {
        let tier: u8 = (badge_id - 320 + 1).try_into().unwrap();
        return (tier, WILDCARD_PROJECT, WILDCARD_SHAPE);
    }
    let tier_u16 = badge_id / 64 + 1;
    let rem = badge_id % 64;
    let project_u16 = rem / 4;
    let shape_u16 = rem % 4;
    (
        tier_u16.try_into().unwrap(),
        project_u16.try_into().unwrap(),
        shape_u16.try_into().unwrap(),
    )
}

fn pack_slot(slot: ShowcaseSlot) -> u128 {
    if slot.tier == 0 {
        return 0;
    }
    let t: u128 = (slot.tier & 0x7).into();
    let p: u128 = (slot.project & 0x1f).into();
    let s: u128 = (slot.shape & 0x7).into();
    t * 256 + p * 8 + s
}

fn unpack_slot(code: u128) -> ShowcaseSlot {
    if code == 0 {
        return empty_slot();
    }
    let (tier_part, rem) = DivRem::div_rem(code, 256_u128.try_into().unwrap());
    let (proj_part, shape_part) = DivRem::div_rem(rem, 8_u128.try_into().unwrap());
    ShowcaseSlot {
        tier: (tier_part & 0x7).try_into().unwrap(),
        project: (proj_part & 0x1f).try_into().unwrap(),
        shape: (shape_part & 0x7).try_into().unwrap(),
    }
}

pub impl PlayerStateStorePacking of StorePacking<PlayerState, felt252> {
    fn pack(value: PlayerState) -> felt252 {
        let mut low: u128 = value.ink_balance.into();
        let mut shift: u128 = TWO_POW_64_U128;

        low += value.last_claim_day.into() * shift;
        shift *= TWO_POW_8_U128;

        low += value.current_streak.into() * shift;
        shift *= TWO_POW_8_U128;

        low += value.holder_mult_bps.into() * shift;
        shift *= TWO_POW_16_U128;

        low += value.calendar_boost_pct.into() * shift;
        shift *= TWO_POW_8_U128;

        low += value.first_claim_day.into() * shift;
        shift *= TWO_POW_8_U128;

        low += value.total_checkins.into() * shift;

        let mut high: u128 = value.calendar_claimed_mask.into() & 0xffffffffff;
        let mut hshift: u128 = TWO_POW_40_U128;

        if value.shiny {
            high += hshift;
        }
        hshift *= 2;
        if value.aligned {
            high += hshift;
        }
        hshift *= 2;
        if value.showcase_minted {
            high += hshift;
        }
        hshift *= 2;
        if value.starknet_aligned {
            high += hshift;
        }

        u256 { low, high }.try_into().unwrap()
    }

    fn unpack(value: felt252) -> PlayerState {
        let u: u256 = value.into();
        let d8: NonZero<u128> = TWO_POW_8_U128.try_into().unwrap();
        let d16: NonZero<u128> = TWO_POW_16_U128.try_into().unwrap();
        let d40: NonZero<u128> = TWO_POW_40_U128.try_into().unwrap();
        let d64: NonZero<u128> = TWO_POW_64_U128.try_into().unwrap();
        let d2: NonZero<u128> = 2_u128.try_into().unwrap();

        let (lo1, ink_r) = DivRem::div_rem(u.low, d64);
        let (lo2, last_claim_r) = DivRem::div_rem(lo1, d8);
        let (lo3, streak_r) = DivRem::div_rem(lo2, d8);
        let (lo4, mult_r) = DivRem::div_rem(lo3, d16);
        let (lo5, boost_r) = DivRem::div_rem(lo4, d8);
        let (lo6, first_claim_r) = DivRem::div_rem(lo5, d8);
        let (_, total_checkins_r) = DivRem::div_rem(lo6, d8);

        let (hi1, mask_r) = DivRem::div_rem(u.high, d40);
        let (hi2, shiny_r) = DivRem::div_rem(hi1, d2);
        let (hi3, aligned_r) = DivRem::div_rem(hi2, d2);
        let (hi4, minted_r) = DivRem::div_rem(hi3, d2);
        let (_, starknet_aligned_r) = DivRem::div_rem(hi4, d2);

        PlayerState {
            ink_balance: ink_r.try_into().unwrap(),
            last_claim_day: last_claim_r.try_into().unwrap(),
            current_streak: streak_r.try_into().unwrap(),
            holder_mult_bps: mult_r.try_into().unwrap(),
            calendar_boost_pct: boost_r.try_into().unwrap(),
            first_claim_day: first_claim_r.try_into().unwrap(),
            total_checkins: total_checkins_r.try_into().unwrap(),
            calendar_claimed_mask: mask_r.try_into().unwrap(),
            shiny: shiny_r == 1,
            aligned: aligned_r == 1,
            showcase_minted: minted_r == 1,
            starknet_aligned: starknet_aligned_r == 1,
        }
    }
}

pub impl ShowcaseGridStorePacking of StorePacking<ShowcaseGrid, felt252> {
    fn pack(value: ShowcaseGrid) -> felt252 {
        let mut packed: u128 = pack_slot(value.slot1);
        let mut shift: u128 = TWO_POW_11_U128;
        packed += pack_slot(value.slot2) * shift;
        shift *= TWO_POW_11_U128;
        packed += pack_slot(value.slot3) * shift;
        shift *= TWO_POW_11_U128;
        packed += pack_slot(value.slot4) * shift;
        shift *= TWO_POW_11_U128;
        packed += pack_slot(value.slot5) * shift;
        shift *= TWO_POW_11_U128;
        packed += pack_slot(value.slot6) * shift;
        shift *= TWO_POW_11_U128;
        packed += pack_slot(value.slot7) * shift;
        shift *= TWO_POW_11_U128;
        packed += pack_slot(value.slot8) * shift;
        packed.into()
    }

    fn unpack(value: felt252) -> ShowcaseGrid {
        let mut v: u128 = value.try_into().unwrap();
        let d11: NonZero<u128> = TWO_POW_11_U128.try_into().unwrap();
        let (q1, r1) = DivRem::div_rem(v, d11);
        let (q2, r2) = DivRem::div_rem(q1, d11);
        let (q3, r3) = DivRem::div_rem(q2, d11);
        let (q4, r4) = DivRem::div_rem(q3, d11);
        let (q5, r5) = DivRem::div_rem(q4, d11);
        let (q6, r6) = DivRem::div_rem(q5, d11);
        let (q7, r7) = DivRem::div_rem(q6, d11);
        ShowcaseGrid {
            slot1: unpack_slot(r1),
            slot2: unpack_slot(r2),
            slot3: unpack_slot(r3),
            slot4: unpack_slot(r4),
            slot5: unpack_slot(r5),
            slot6: unpack_slot(r6),
            slot7: unpack_slot(r7),
            slot8: unpack_slot(q7),
        }
    }
}

pub impl PackStashStorePacking of StorePacking<PackStash, felt252> {
    fn pack(value: PackStash) -> felt252 {
        let mut low: u128 = value.explorer_packs.into();
        let mut shift: u128 = TWO_POW_32_U128;
        low += value.adventurer_packs.into() * shift;
        shift *= TWO_POW_32_U128;
        low += value.degen_packs.into() * shift;
        shift *= TWO_POW_32_U128;
        low += value.explorer_nonce.into() * shift;

        let high: u128 = value.adventurer_nonce.into()
            + value.degen_nonce.into() * TWO_POW_32_U128;

        u256 { low, high }.try_into().unwrap()
    }

    fn unpack(value: felt252) -> PackStash {
        let u: u256 = value.into();
        let d32: NonZero<u128> = TWO_POW_32_U128.try_into().unwrap();
        let (lo1, exp_p) = DivRem::div_rem(u.low, d32);
        let (lo2, adv_p) = DivRem::div_rem(lo1, d32);
        let (exp_n, deg_p) = DivRem::div_rem(lo2, d32);
        let (deg_n, adv_n) = DivRem::div_rem(u.high, d32);

        PackStash {
            explorer_packs: exp_p.try_into().unwrap(),
            adventurer_packs: adv_p.try_into().unwrap(),
            degen_packs: deg_p.try_into().unwrap(),
            explorer_nonce: exp_n.try_into().unwrap(),
            adventurer_nonce: adv_n.try_into().unwrap(),
            degen_nonce: deg_n.try_into().unwrap(),
        }
    }
}

pub impl PendingPackCommitStorePacking of StorePacking<PendingPackCommit, felt252> {
    fn pack(value: PendingPackCommit) -> felt252 {
        let low: u128 = value.commit_id.into() + value.commit_block.into() * TWO_POW_64_U128;
        let high: u128 = value.pack_type.into()
            + value.count.into() * TWO_POW_8_U128
            + value.bias.into() * TWO_POW_40_U128
            + value.base_nonce.into() * TWO_POW_48_U128;
        u256 { low, high }.try_into().unwrap()
    }

    fn unpack(value: felt252) -> PendingPackCommit {
        let u: u256 = value.into();
        let d8: NonZero<u128> = TWO_POW_8_U128.try_into().unwrap();
        let d32: NonZero<u128> = TWO_POW_32_U128.try_into().unwrap();
        let d64: NonZero<u128> = TWO_POW_64_U128.try_into().unwrap();

        let (commit_block_u, commit_id_u) = DivRem::div_rem(u.low, d64);
        let (hi1, pack_type_u) = DivRem::div_rem(u.high, d8);
        let (hi2, count_u) = DivRem::div_rem(hi1, d32);
        let (base_nonce_u, bias_u) = DivRem::div_rem(hi2, d8);

        PendingPackCommit {
            commit_id: commit_id_u.try_into().unwrap(),
            commit_block: commit_block_u.try_into().unwrap(),
            pack_type: pack_type_u.try_into().unwrap(),
            count: count_u.try_into().unwrap(),
            bias: bias_u.try_into().unwrap(),
            base_nonce: base_nonce_u.try_into().unwrap(),
        }
    }
}

pub impl PendingForgeCommitStorePacking of StorePacking<PendingForgeCommit, felt252> {
    fn pack(value: PendingForgeCommit) -> felt252 {
        let low: u128 = value.commit_id.into() + value.commit_block.into() * TWO_POW_64_U128;
        let high: u128 = value.recipe_count.into() + value.base_nonce.into() * TWO_POW_8_U128;
        u256 { low, high }.try_into().unwrap()
    }

    fn unpack(value: felt252) -> PendingForgeCommit {
        let u: u256 = value.into();
        let d8: NonZero<u128> = TWO_POW_8_U128.try_into().unwrap();
        let d64: NonZero<u128> = TWO_POW_64_U128.try_into().unwrap();

        let (commit_block_u, commit_id_u) = DivRem::div_rem(u.low, d64);
        let (base_nonce_u, recipe_count_u) = DivRem::div_rem(u.high, d8);

        PendingForgeCommit {
            commit_id: commit_id_u.try_into().unwrap(),
            commit_block: commit_block_u.try_into().unwrap(),
            recipe_count: recipe_count_u.try_into().unwrap(),
            base_nonce: base_nonce_u.try_into().unwrap(),
        }
    }
}
