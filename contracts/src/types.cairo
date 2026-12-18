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
pub const CALENDAR_DAYS: u8 = 40;
pub const SECONDS_PER_DAY: u64 = 86400;
pub const SEASON_DURATION_SECS: u64 = 50 * 86400;
pub const DEFAULT_HOLDER_MULT_BPS: u16 = 10000;
pub const BASE_FAUCET_INK: u64 = 150;

const TWO_POW_8: u256 = 0x100;
const TWO_POW_16: u256 = 0x10000;
const TWO_POW_32: u256 = 0x100000000;
const TWO_POW_40: u256 = 0x10000000000;
const TWO_POW_64: u256 = 0x10000000000000000;
const TWO_POW_11: u256 = 0x800;

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct PlayerState {
    pub ink_balance: u64,
    pub last_claim_day: u8,
    pub current_streak: u8,
    pub holder_mult_bps: u16,
    pub calendar_boost_pct: u8,
    pub calendar_claimed_mask: u64,
    pub shiny: bool,
    pub aligned: bool,
    pub showcase_minted: bool,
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

pub fn default_player_state() -> PlayerState {
    PlayerState {
        ink_balance: 0,
        last_claim_day: 0,
        current_streak: 0,
        holder_mult_bps: DEFAULT_HOLDER_MULT_BPS,
        calendar_boost_pct: 0,
        calendar_claimed_mask: 0,
        shiny: false,
        aligned: false,
        showcase_minted: false,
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

pub fn effective_holder_bps(state: PlayerState) -> u16 {
    if state.holder_mult_bps == 0 {
        DEFAULT_HOLDER_MULT_BPS
    } else {
        state.holder_mult_bps
    }
}

pub fn get_pack_cost(pack_type: u8) -> u64 {
    if pack_type == PACK_EXPLORER {
        150
    } else if pack_type == PACK_ADVENTURER {
        400
    } else if pack_type == PACK_DEGEN {
        850
    } else {
        panic!("Invalid pack type")
    }
}

pub fn get_forge_cost(source_tier: u8) -> u64 {
    assert!(source_tier >= 2 && source_tier <= 5, "Invalid forge tier");
    (5_u64 - source_tier.into()) * 110_u64
}

pub fn get_inscribe_cost(tier: u8) -> u64 {
    assert!(tier >= 1 && tier <= 5, "Invalid badge tier");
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
    assert!(tier >= 1 && tier <= 5, "Invalid badge tier");
    if project == WILDCARD_PROJECT || shape == WILDCARD_SHAPE {
        return 320 + (tier - 1).into();
    }
    assert!(project < NUM_PROJECTS, "Invalid project id");
    assert!(shape < NUM_SHAPES, "Invalid shape id");
    (tier - 1).into() * 64 + project.into() * 4 + shape.into()
}

pub fn decode_badge_id(badge_id: u16) -> (u8, u8, u8) {
    assert!(badge_id < NUM_BADGE_IDS, "Invalid badge id");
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

fn pack_slot(slot: ShowcaseSlot) -> u256 {
    if slot.tier == 0 {
        return 0;
    }
    let t: u256 = (slot.tier & 0x7).into();
    let p: u256 = (slot.project & 0x1f).into();
    let s: u256 = (slot.shape & 0x7).into();
    t * 256 + p * 8 + s
}

fn unpack_slot(code: u256) -> ShowcaseSlot {
    if code == 0 {
        return empty_slot();
    }
    let tier: u8 = ((code / 256) & 0x7).try_into().unwrap();
    let project: u8 = ((code / 8) & 0x1f).try_into().unwrap();
    let shape: u8 = (code & 0x7).try_into().unwrap();
    ShowcaseSlot { tier, project, shape }
}

pub impl PlayerStateStorePacking of StorePacking<PlayerState, felt252> {
    fn pack(value: PlayerState) -> felt252 {
        let mut packed: u256 = value.ink_balance.into();
        let mut shift: u256 = TWO_POW_64;

        packed += value.last_claim_day.into() * shift;
        shift *= TWO_POW_8;

        packed += value.current_streak.into() * shift;
        shift *= TWO_POW_8;

        packed += value.holder_mult_bps.into() * shift;
        shift *= TWO_POW_16;

        packed += value.calendar_boost_pct.into() * shift;
        shift *= TWO_POW_8;

        let mask40: u256 = value.calendar_claimed_mask.into() & 0xffffffffff;
        packed += mask40 * shift;
        shift *= TWO_POW_40;

        if value.shiny {
            packed += shift;
        }
        shift *= 2;
        if value.aligned {
            packed += shift;
        }
        shift *= 2;
        if value.showcase_minted {
            packed += shift;
        }

        packed.try_into().unwrap()
    }

    fn unpack(value: felt252) -> PlayerState {
        let mut v: u256 = value.into();

        let ink_balance: u64 = (v % TWO_POW_64).try_into().unwrap();
        v /= TWO_POW_64;

        let last_claim_day: u8 = (v % TWO_POW_8).try_into().unwrap();
        v /= TWO_POW_8;

        let current_streak: u8 = (v % TWO_POW_8).try_into().unwrap();
        v /= TWO_POW_8;

        let holder_mult_bps: u16 = (v % TWO_POW_16).try_into().unwrap();
        v /= TWO_POW_16;

        let calendar_boost_pct: u8 = (v % TWO_POW_8).try_into().unwrap();
        v /= TWO_POW_8;

        let calendar_claimed_mask: u64 = (v % TWO_POW_40).try_into().unwrap();
        v /= TWO_POW_40;

        let shiny = (v % 2) == 1;
        v /= 2;
        let aligned = (v % 2) == 1;
        v /= 2;
        let showcase_minted = (v % 2) == 1;

        PlayerState {
            ink_balance,
            last_claim_day,
            current_streak,
            holder_mult_bps,
            calendar_boost_pct,
            calendar_claimed_mask,
            shiny,
            aligned,
            showcase_minted,
        }
    }
}

pub impl ShowcaseGridStorePacking of StorePacking<ShowcaseGrid, felt252> {
    fn pack(value: ShowcaseGrid) -> felt252 {
        let mut packed: u256 = pack_slot(value.slot1);
        let mut shift: u256 = TWO_POW_11;
        packed += pack_slot(value.slot2) * shift;
        shift *= TWO_POW_11;
        packed += pack_slot(value.slot3) * shift;
        shift *= TWO_POW_11;
        packed += pack_slot(value.slot4) * shift;
        shift *= TWO_POW_11;
        packed += pack_slot(value.slot5) * shift;
        shift *= TWO_POW_11;
        packed += pack_slot(value.slot6) * shift;
        shift *= TWO_POW_11;
        packed += pack_slot(value.slot7) * shift;
        shift *= TWO_POW_11;
        packed += pack_slot(value.slot8) * shift;
        packed.try_into().unwrap()
    }

    fn unpack(value: felt252) -> ShowcaseGrid {
        let mut v: u256 = value.into();
        let slot1 = unpack_slot(v % TWO_POW_11);
        v /= TWO_POW_11;
        let slot2 = unpack_slot(v % TWO_POW_11);
        v /= TWO_POW_11;
        let slot3 = unpack_slot(v % TWO_POW_11);
        v /= TWO_POW_11;
        let slot4 = unpack_slot(v % TWO_POW_11);
        v /= TWO_POW_11;
        let slot5 = unpack_slot(v % TWO_POW_11);
        v /= TWO_POW_11;
        let slot6 = unpack_slot(v % TWO_POW_11);
        v /= TWO_POW_11;
        let slot7 = unpack_slot(v % TWO_POW_11);
        v /= TWO_POW_11;
        let slot8 = unpack_slot(v % TWO_POW_11);
        ShowcaseGrid { slot1, slot2, slot3, slot4, slot5, slot6, slot7, slot8 }
    }
}

pub impl PackStashStorePacking of StorePacking<PackStash, felt252> {
    fn pack(value: PackStash) -> felt252 {
        let mut packed: u256 = value.explorer_packs.into();
        let mut shift: u256 = TWO_POW_32;
        packed += value.adventurer_packs.into() * shift;
        shift *= TWO_POW_32;
        packed += value.degen_packs.into() * shift;
        shift *= TWO_POW_32;
        packed += value.explorer_nonce.into() * shift;
        shift *= TWO_POW_32;
        packed += value.adventurer_nonce.into() * shift;
        shift *= TWO_POW_32;
        packed += value.degen_nonce.into() * shift;
        packed.try_into().unwrap()
    }

    fn unpack(value: felt252) -> PackStash {
        let mut v: u256 = value.into();
        let explorer_packs: u32 = (v % TWO_POW_32).try_into().unwrap();
        v /= TWO_POW_32;
        let adventurer_packs: u32 = (v % TWO_POW_32).try_into().unwrap();
        v /= TWO_POW_32;
        let degen_packs: u32 = (v % TWO_POW_32).try_into().unwrap();
        v /= TWO_POW_32;
        let explorer_nonce: u32 = (v % TWO_POW_32).try_into().unwrap();
        v /= TWO_POW_32;
        let adventurer_nonce: u32 = (v % TWO_POW_32).try_into().unwrap();
        v /= TWO_POW_32;
        let degen_nonce: u32 = (v % TWO_POW_32).try_into().unwrap();

        PackStash {
            explorer_packs,
            adventurer_packs,
            degen_packs,
            explorer_nonce,
            adventurer_nonce,
            degen_nonce,
        }
    }
}
