use core::poseidon::poseidon_hash_span;
use crate::types::{decode_badge_id, encode_badge_id, get_forge_cost, is_wildcard_id};

#[derive(Copy, Drop, Serde, PartialEq, Debug)]
pub struct ForgeValidation {
    pub is_deterministic: bool,
    pub deterministic_output_id: u16,
    pub ink_cost: u64,
    pub target_tier: u8,
}

pub struct ForgeResolution {
    pub output_badge_id: u16,
    pub ink_cost: u64,
    pub target_tier: u8,
}

/// Validates 3 input badge IDs against the 3 canonical Forge recipes without consuming entropy.
/// Returns whether the outcome is 100% deterministic (eligible for instant 1-tx execution)
/// or random (must go through commit-reveal).
pub fn validate_forge_recipe(b1: u16, b2: u16, b3: u16) -> ForgeValidation {
    let (t1, p1, s1) = decode_badge_id(b1);
    let (t2, p2, s2) = decode_badge_id(b2);
    let (t3, p3, s3) = decode_badge_id(b3);

    assert(t1 == t2 && t2 == t3, 'Mismatched badge tiers');
    assert(t1 >= 2 && t1 <= 5, 'T1 cannot be forged');

    let target_tier = t1 - 1;
    let ink_cost = get_forge_cost(t1);

    let w1 = is_wildcard_id(b1);
    let w2 = is_wildcard_id(b2);
    let w3 = is_wildcard_id(b3);
    let wc_count: u8 = (if w1 {
        1
    } else {
        0
    }) + (if w2 {
        1
    } else {
        0
    }) + (if w3 {
        1
    } else {
        0
    });

    assert(wc_count <= 1, 'Max 1 wildcard per forge');

    // Recipe 2: Wildcard Merge (2 matching non-wildcard project + 1 wildcard)
    if wc_count == 1 {
        let (reg_p1, reg_s1, reg_p2, reg_s2) = if w1 {
            (p2, s2, p3, s3)
        } else if w2 {
            (p1, s1, p3, s3)
        } else {
            (p1, s1, p2, s2)
        };
        assert(reg_p1 == reg_p2, 'Wildcard needs 2 same project');
        let is_det = reg_s1 == reg_s2;
        return ForgeValidation {
            is_deterministic: is_det,
            deterministic_output_id: if is_det {
                encode_badge_id(target_tier, reg_p1, reg_s1)
            } else {
                0
            },
            ink_cost,
            target_tier,
        };
    }

    // Recipe 1: Standard Project Merge (3 same project, any shapes)
    if p1 == p2 && p2 == p3 {
        let is_det = s1 == s2 && s2 == s3;
        return ForgeValidation {
            is_deterministic: is_det,
            deterministic_output_id: if is_det {
                encode_badge_id(target_tier, p1, s1)
            } else {
                0
            },
            ink_cost,
            target_tier,
        };
    }

    // Recipe 3: Mixed-Project Shape Merge (all same shape, strictly 2 of Project A + 1 of Project B)
    assert(s1 == s2 && s2 == s3, 'Invalid mixed forge recipe');
    let valid_two_one = (p1 == p2 && p1 != p3)
        || (p1 == p3 && p1 != p2)
        || (p2 == p3 && p2 != p1);
    assert(valid_two_one, 'Mixed shape needs 2+1 projects');

    ForgeValidation {
        is_deterministic: false,
        deterministic_output_id: 0,
        ink_cost,
        target_tier,
    }
}

/// Validates 3 input badge IDs against the 3 canonical Forge recipes and resolves outcome deterministically:
/// 1. Standard Project Merge (3 regular same project -> 100% project, uniform 1/3 shapes)
/// 2. Wildcard Merge (2 regular same project + 1 Wildcard -> 100% project, 50/50 regular shapes)
/// 3. Mixed-Project Shape Merge (3 regular same shape; 2 Proj A + 1 Proj B -> 67% A / 33% B, 100% shape)
pub fn resolve_forge_recipe(
    b1: u16, b2: u16, b3: u16, entropy: felt252, player_felt: felt252, forge_nonce: u64,
) -> ForgeResolution {
    let (t1, p1, s1) = decode_badge_id(b1);
    let (t2, p2, s2) = decode_badge_id(b2);
    let (t3, p3, s3) = decode_badge_id(b3);

    assert(t1 == t2 && t2 == t3, 'Mismatched badge tiers');
    assert(t1 >= 2 && t1 <= 5, 'T1 cannot be forged');

    let target_tier = t1 - 1;
    let ink_cost = get_forge_cost(t1);

    let w1 = is_wildcard_id(b1);
    let w2 = is_wildcard_id(b2);
    let w3 = is_wildcard_id(b3);
    let wc_count: u8 = (if w1 {
        1
    } else {
        0
    }) + (if w2 {
        1
    } else {
        0
    }) + (if w3 {
        1
    } else {
        0
    });

    assert(wc_count <= 1, 'Max 1 wildcard per forge');

    let rng_u256: u256 = poseidon_hash_span(
        array![entropy, player_felt, forge_nonce.into(), b1.into(), b2.into(), b3.into()].span(),
    )
        .into();
    let roll6: u8 = (rng_u256.low % 6).try_into().unwrap();

    // Recipe 2: Wildcard Merge (2 matching non-wildcard project + 1 wildcard)
    if wc_count == 1 {
        let (reg_p1, reg_s1, reg_p2, reg_s2) = if w1 {
            (p2, s2, p3, s3)
        } else if w2 {
            (p1, s1, p3, s3)
        } else {
            (p1, s1, p2, s2)
        };
        assert(reg_p1 == reg_p2, 'Wildcard needs 2 same project');
        let chosen_shape = if (roll6 % 2) == 0 {
            reg_s1
        } else {
            reg_s2
        };
        return ForgeResolution {
            output_badge_id: encode_badge_id(target_tier, reg_p1, chosen_shape),
            ink_cost,
            target_tier,
        };
    }

    // Recipe 1: Standard Project Merge (3 same project, any shapes)
    if p1 == p2 && p2 == p3 {
        let pick = roll6 % 3;
        let chosen_shape = if pick == 0 {
            s1
        } else if pick == 1 {
            s2
        } else {
            s3
        };
        return ForgeResolution {
            output_badge_id: encode_badge_id(target_tier, p1, chosen_shape),
            ink_cost,
            target_tier,
        };
    }

    // Recipe 3: Mixed-Project Shape Merge (all same shape, strictly 2 of Project A + 1 of Project B)
    assert(s1 == s2 && s2 == s3, 'Invalid mixed forge recipe');
    let (maj_proj, min_proj) = if p1 == p2 && p1 != p3 {
        (p1, p3)
    } else if p1 == p3 && p1 != p2 {
        (p1, p2)
    } else if p2 == p3 && p2 != p1 {
        (p2, p1)
    } else {
        core::panic_with_felt252('Mixed shape needs 2+1 projects')
    };

    let pick = roll6 % 3;
    let chosen_proj = if pick < 2 {
        maj_proj
    } else {
        min_proj
    };

    ForgeResolution {
        output_badge_id: encode_badge_id(target_tier, chosen_proj, s1),
        ink_cost,
        target_tier,
    }
}
