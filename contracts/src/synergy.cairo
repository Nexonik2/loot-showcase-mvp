use crate::types::{ShowcaseGrid, ShowcaseSlot, get_base_tier_yield};

fn accumulate_neighbor(
    target: ShowcaseSlot,
    neighbor: ShowcaseSlot,
    ref project_matches: u64,
    ref shape_matches: u64,
) {
    if neighbor.tier == 0 {
        return;
    }
    if target.project == neighbor.project {
        project_matches += 1;
    }
    if target.shape == neighbor.shape {
        shape_matches += 1;
    }
}

fn slot_yield_x4_2n(slot: ShowcaseSlot, n1: ShowcaseSlot, n2: ShowcaseSlot) -> u64 {
    if slot.tier == 0 {
        return 0;
    }
    let mut project_matches: u64 = 0;
    let mut shape_matches: u64 = 0;
    accumulate_neighbor(slot, n1, ref project_matches, ref shape_matches);
    accumulate_neighbor(slot, n2, ref project_matches, ref shape_matches);
    get_base_tier_yield(slot.tier) * (4 + project_matches + shape_matches)
}

fn slot_yield_x4_3n(
    slot: ShowcaseSlot, n1: ShowcaseSlot, n2: ShowcaseSlot, n3: ShowcaseSlot,
) -> u64 {
    if slot.tier == 0 {
        return 0;
    }
    let mut project_matches: u64 = 0;
    let mut shape_matches: u64 = 0;
    accumulate_neighbor(slot, n1, ref project_matches, ref shape_matches);
    accumulate_neighbor(slot, n2, ref project_matches, ref shape_matches);
    accumulate_neighbor(slot, n3, ref project_matches, ref shape_matches);
    get_base_tier_yield(slot.tier) * (4 + project_matches + shape_matches)
}

/// Evaluates the exact 2x4 orthogonal adjacency yield matching `calculateShowcaseTotalYield`:
/// +25% per Project match (+1 in x4 units), +25% per Shape match (+1 in x4 units), floored at sum.
pub fn calculate_claimable_yield(grid: ShowcaseGrid) -> u64 {
    let mut total_x4: u64 = 0;
    // Top row: 1(2,5) - 2(1,3,6) - 3(2,4,7) - 4(3,8)
    total_x4 += slot_yield_x4_2n(grid.slot1, grid.slot2, grid.slot5);
    total_x4 += slot_yield_x4_3n(grid.slot2, grid.slot1, grid.slot3, grid.slot6);
    total_x4 += slot_yield_x4_3n(grid.slot3, grid.slot2, grid.slot4, grid.slot7);
    total_x4 += slot_yield_x4_2n(grid.slot4, grid.slot3, grid.slot8);

    // Bottom row: 5(1,6) - 6(2,5,7) - 7(3,6,8) - 8(4,7)
    total_x4 += slot_yield_x4_2n(grid.slot5, grid.slot1, grid.slot6);
    total_x4 += slot_yield_x4_3n(grid.slot6, grid.slot2, grid.slot5, grid.slot7);
    total_x4 += slot_yield_x4_3n(grid.slot7, grid.slot3, grid.slot6, grid.slot8);
    total_x4 += slot_yield_x4_2n(grid.slot8, grid.slot4, grid.slot7);

    total_x4 / 4
}

pub fn get_showcase_slot(grid: ShowcaseGrid, slot_id: u8) -> ShowcaseSlot {
    assert(slot_id >= 1 && slot_id <= 8, 'Invalid showcase slot id');
    if slot_id == 1 {
        grid.slot1
    } else if slot_id == 2 {
        grid.slot2
    } else if slot_id == 3 {
        grid.slot3
    } else if slot_id == 4 {
        grid.slot4
    } else if slot_id == 5 {
        grid.slot5
    } else if slot_id == 6 {
        grid.slot6
    } else if slot_id == 7 {
        grid.slot7
    } else {
        grid.slot8
    }
}

pub fn swap_showcase_slots_in_grid(grid: ShowcaseGrid, slot_a: u8, slot_b: u8) -> ShowcaseGrid {
    assert(slot_a >= 1 && slot_a <= 8, 'Invalid showcase slot id');
    assert(slot_b >= 1 && slot_b <= 8, 'Invalid showcase slot id');
    assert(slot_a != slot_b, 'Cannot swap identical slots');
    let a = get_showcase_slot(grid, slot_a);
    let b = get_showcase_slot(grid, slot_b);
    let next = set_showcase_slot(grid, slot_a, b);
    set_showcase_slot(next, slot_b, a)
}

pub fn set_showcase_slot(grid: ShowcaseGrid, slot_id: u8, slot: ShowcaseSlot) -> ShowcaseGrid {
    assert(slot_id >= 1 && slot_id <= 8, 'Invalid showcase slot id');
    let mut next = grid;
    if slot_id == 1 {
        next.slot1 = slot;
    } else if slot_id == 2 {
        next.slot2 = slot;
    } else if slot_id == 3 {
        next.slot3 = slot;
    } else if slot_id == 4 {
        next.slot4 = slot;
    } else if slot_id == 5 {
        next.slot5 = slot;
    } else if slot_id == 6 {
        next.slot6 = slot;
    } else if slot_id == 7 {
        next.slot7 = slot;
    } else {
        next.slot8 = slot;
    }
    next
}
