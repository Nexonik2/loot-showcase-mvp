use core::poseidon::poseidon_hash_span;
use crate::types::{
    NONE_BIAS, NUM_PROJECTS, NUM_SHAPES, PACK_ADVENTURER, PACK_DEGEN, PACK_EXPLORER,
    WILDCARD_PROJECT, WILDCARD_SHAPE, encode_badge_id,
};

#[derive(Copy, Drop)]
pub struct BadgeSkeleton {
    pub tier: u8,
    pub is_wildcard: bool,
    pub bias_hit: bool,
    pub fallback_proj_full: u8, // 0..15
    pub fallback_proj_alt: u8, // 0..14 (skips chosen bias)
    pub fallback_shape_full: u8, // 0..3
    pub fallback_shape_alt: u8, // 0..2 (skips chosen bias)
}

fn roll_tier(pack_type: u8, r100: u8) -> u8 {
    if pack_type == PACK_EXPLORER {
        if r100 < 65 {
            5
        } else {
            4
        }
    } else if pack_type == PACK_ADVENTURER {
        if r100 < 49 {
            5
        } else if r100 < 84 {
            4
        } else if r100 < 98 {
            3
        } else {
            2
        }
    } else if pack_type == PACK_DEGEN {
        if r100 < 35 {
            5
        } else if r100 < 73 {
            4
        } else if r100 < 95 {
            3
        } else {
            2
        }
    } else {
        core::panic_with_felt252('Invalid pack type')
    }
}

/// Extracts 5 independent badge skeletons from just 2 native Poseidon hashes per pack.
/// Each slot consumes a disjoint 42-bit word across h0 (low 126 + high 125) and h1.
pub fn expand_pack_skeletons(
    entropy: felt252, player_felt: felt252, pack_type: u8, nonce: u32,
) -> Array<BadgeSkeleton> {
    let pack_seed = poseidon_hash_span(
        array![entropy, player_felt, pack_type.into(), nonce.into()].span(),
    );
    let h0_u256: u256 = poseidon_hash_span(array![pack_seed, 0].span()).into();
    let h1_u256: u256 = poseidon_hash_span(array![pack_seed, 1].span()).into();

    // 5 words of 42 bits each: 3 from h0 (low/high safe 251-bit felt), 2 from h1
    let mut words: Array<u64> = array![];
    let mask42: u128 = 0x3ffffffffff;
    let two42: u128 = 0x40000000000;

    let mut w0_block = h0_u256.low;
    words.append((w0_block & mask42).try_into().unwrap());
    w0_block /= two42;
    words.append((w0_block & mask42).try_into().unwrap());
    w0_block /= two42;
    words.append(((w0_block & 0xfffffffffff) ^ (h0_u256.high & mask42)).try_into().unwrap());

    let mut w1_block = h1_u256.low;
    words.append((w1_block & mask42).try_into().unwrap());
    w1_block /= two42;
    words.append((w1_block & mask42).try_into().unwrap());

    let wc_threshold: u8 = if pack_type == PACK_ADVENTURER {
        10
    } else {
        5
    };
    let bias_threshold: u8 = if pack_type == PACK_EXPLORER {
        80
    } else if pack_type == PACK_ADVENTURER {
        15
    } else {
        45
    };

    let mut skeletons: Array<BadgeSkeleton> = array![];
    let mut i: usize = 0;
    while i < 5 {
        let mut word: u64 = *words.at(i);

        let r_tier: u8 = (word % 100).try_into().unwrap();
        word /= 100;

        let r_wc: u8 = (word % 100).try_into().unwrap();
        word /= 100;

        let r_bias: u8 = (word % 100).try_into().unwrap();
        word /= 100;

        let proj_raw: u8 = (word % 240).try_into().unwrap(); // 240 = lcm(16, 15) -> zero modulo bias!
        word /= 240;

        let shape_raw: u8 = (word % 12).try_into().unwrap(); // 12 = lcm(4, 3) -> zero modulo bias!

        skeletons
            .append(
                BadgeSkeleton {
                    tier: roll_tier(pack_type, r_tier),
                    is_wildcard: r_wc < wc_threshold,
                    bias_hit: r_bias < bias_threshold,
                    fallback_proj_full: proj_raw % NUM_PROJECTS,
                    fallback_proj_alt: proj_raw % (NUM_PROJECTS - 1),
                    fallback_shape_full: shape_raw % NUM_SHAPES,
                    fallback_shape_alt: shape_raw % (NUM_SHAPES - 1),
                },
            );
        i += 1;
    }

    skeletons
}

/// Applies player affiliation bias strictly post-roll onto an already-fixed RNG skeleton.
pub fn resolve_skeleton_badge_id(
    skeleton: BadgeSkeleton, pack_type: u8, bias: u8,
) -> u16 {
    if skeleton.is_wildcard {
        return encode_badge_id(skeleton.tier, WILDCARD_PROJECT, WILDCARD_SHAPE);
    }

    let project: u8 = if (pack_type == PACK_DEGEN || pack_type == PACK_ADVENTURER)
        && bias < NUM_PROJECTS {
        if skeleton.bias_hit {
            bias
        } else if skeleton.fallback_proj_alt < bias {
            skeleton.fallback_proj_alt
        } else {
            skeleton.fallback_proj_alt + 1
        }
    } else {
        skeleton.fallback_proj_full
    };

    let shape: u8 = if pack_type == PACK_EXPLORER && bias < NUM_SHAPES {
        if skeleton.bias_hit {
            bias
        } else if skeleton.fallback_shape_alt < bias {
            skeleton.fallback_shape_alt
        } else {
            skeleton.fallback_shape_alt + 1
        }
    } else {
        skeleton.fallback_shape_full
    };

    encode_badge_id(skeleton.tier, project, shape)
}

pub fn validate_pack_bias(pack_type: u8, bias: u8) {
    assert(
        pack_type == PACK_EXPLORER || pack_type == PACK_ADVENTURER || pack_type == PACK_DEGEN,
        'Invalid pack type',
    );
    if bias == NONE_BIAS {
        return;
    }
    if pack_type == PACK_EXPLORER {
        assert(bias < NUM_SHAPES, 'Invalid shape bias');
    } else {
        assert(bias < NUM_PROJECTS, 'Invalid project bias');
    }
}
