use crate::types::{
    PackStash, PendingForgeCommit, PendingPackCommit, PlayerState, ShowcaseGrid,
};
use crate::vrf::VrfProof;
use starknet::ContractAddress;
use starknet::eth_address::EthAddress;

#[derive(Drop, Serde, PartialEq, Debug)]
pub struct PlayerSnapshot {
    pub state: PlayerState,
    pub showcase: ShowcaseGrid,
    pub pack_stash: PackStash,
    pub daily_showcase_yield: u64,
    pub current_season_day: u8,
    pub showcase_owner: ContractAddress,
}

#[starknet::interface]
pub trait ILootShowcase<TContractState> {
    // SRC-5 Introspection
    fn supports_interface(self: @TContractState, interface_id: felt252) -> bool;

    // Metadata & Renderer Views
    fn name(self: @TContractState) -> ByteArray;
    fn symbol(self: @TContractState) -> ByteArray;
    fn uri(self: @TContractState, token_id: u256) -> ByteArray;
    fn get_svg_renderer(self: @TContractState) -> ContractAddress;
    fn is_svg_renderer_frozen(self: @TContractState) -> bool;
    fn get_showcase_nft(self: @TContractState) -> ContractAddress;
    fn get_showcase_render_data(
        self: @TContractState, player: ContractAddress,
    ) -> (ShowcaseGrid, u64, bool, ContractAddress);

    fn get_season_info(self: @TContractState) -> (u64, u64, u8, felt252);
    fn get_post_season_end_timestamp(self: @TContractState) -> u64;
    fn get_owner(self: @TContractState) -> ContractAddress;
    fn get_pending_owner(self: @TContractState) -> ContractAddress;
    fn get_vrf_public_key(self: @TContractState) -> (felt252, felt252);
    fn get_pending_pack_commit(
        self: @TContractState, player: ContractAddress,
    ) -> PendingPackCommit;
    fn get_pending_forge_commit(
        self: @TContractState, player: ContractAddress,
    ) -> (PendingForgeCommit, Array<(u16, u16, u16)>);
    fn get_starknet_merkle_root(self: @TContractState) -> felt252;
    fn is_evm_aligned(self: @TContractState, evm_address: EthAddress) -> bool;
    fn is_starknet_aligned(self: @TContractState, starknet_wallet: ContractAddress) -> bool;
    fn get_player_snapshot(self: @TContractState, player: ContractAddress) -> PlayerSnapshot;
    fn get_showcase_yield(self: @TContractState, player: ContractAddress) -> u64;
    fn get_badge_balances(self: @TContractState, player: ContractAddress) -> Array<(u16, u32)>;

    // Standard ERC-1155 Tradable Badge Interface (snake_case)
    fn balance_of(self: @TContractState, account: ContractAddress, id: u256) -> u256;
    fn balance_of_batch(
        self: @TContractState, accounts: Span<ContractAddress>, ids: Span<u256>,
    ) -> Span<u256>;
    fn is_approved_for_all(
        self: @TContractState, account: ContractAddress, operator: ContractAddress,
    ) -> bool;
    fn set_approval_for_all(ref self: TContractState, operator: ContractAddress, approved: bool);
    fn safe_transfer_from(
        ref self: TContractState,
        from: ContractAddress,
        to: ContractAddress,
        id: u256,
        value: u256,
        data: Span<felt252>,
    );
    fn safe_batch_transfer_from(
        ref self: TContractState,
        from: ContractAddress,
        to: ContractAddress,
        ids: Span<u256>,
        values: Span<u256>,
        data: Span<felt252>,
    );

    // ERC-1155 CamelCase Aliases
    fn balanceOf(self: @TContractState, account: ContractAddress, tokenId: u256) -> u256;
    fn balanceOfBatch(
        self: @TContractState, accounts: Span<ContractAddress>, tokenIds: Span<u256>,
    ) -> Span<u256>;
    fn isApprovedForAll(
        self: @TContractState, owner: ContractAddress, operator: ContractAddress,
    ) -> bool;
    fn setApprovalForAll(ref self: TContractState, operator: ContractAddress, approved: bool);
    fn safeTransferFrom(
        ref self: TContractState,
        from: ContractAddress,
        to: ContractAddress,
        tokenId: u256,
        value: u256,
        data: Span<felt252>,
    );
    fn safeBatchTransferFrom(
        ref self: TContractState,
        from: ContractAddress,
        to: ContractAddress,
        tokenIds: Span<u256>,
        values: Span<u256>,
        data: Span<felt252>,
    );

    // Showcase Ownership View (transfers live on dedicated ERC-721 ShowcaseNFT)
    fn owner_of_showcase(self: @TContractState, token_id: u256) -> ContractAddress;

    // Core Gameplay Actions
    fn align_evm_wallet(
        ref self: TContractState,
        evm_address: EthAddress,
        sig_r: u256,
        sig_s: u256,
        y_parity: bool,
        mult_bps: u16,
        starter_ink: u64,
        starter_exp: u32,
        starter_adv: u32,
        starter_deg: u32,
        merkle_proof: Span<felt252>,
    );
    fn align_starknet_wallet(
        ref self: TContractState,
        starknet_wallet: ContractAddress,
        signature: Span<felt252>,
        mult_bps: u16,
        starter_ink: u64,
        starter_exp: u32,
        starter_adv: u32,
        starter_deg: u32,
        merkle_proof: Span<felt252>,
    );
    fn claim_daily_faucet(ref self: TContractState) -> u64;
    fn claim_calendar_day(ref self: TContractState, day: u8);
    fn buy_packs(ref self: TContractState, pack_type: u8, count: u32);
    fn commit_open_packs(ref self: TContractState, pack_type: u8, count: u32, bias: u8) -> u64;
    fn reveal_open_packs(
        ref self: TContractState, player: ContractAddress, proof: VrfProof,
    ) -> Array<u16>;
    fn reveal_open_packs_fallback(ref self: TContractState, player: ContractAddress) -> Array<u16>;
    fn forge_badges(ref self: TContractState, b1: u16, b2: u16, b3: u16) -> u16;
    fn forge_batch(ref self: TContractState, recipes: Span<(u16, u16, u16)>) -> Array<u16>;
    fn commit_forge(ref self: TContractState, recipes: Span<(u16, u16, u16)>) -> u64;
    fn reveal_forge(
        ref self: TContractState, player: ContractAddress, proof: VrfProof,
    ) -> Array<u16>;
    fn reveal_forge_fallback(ref self: TContractState, player: ContractAddress) -> Array<u16>;
    fn inscribe_slot(ref self: TContractState, slot_id: u8, badge_id: u16);
    fn swap_showcase_slots(ref self: TContractState, slot_a: u8, slot_b: u8);
    fn mint_showcase(ref self: TContractState);

    // Owner Admin
    fn set_eligibility_merkle_root(ref self: TContractState, new_root: felt252);
    fn set_starknet_eligibility_merkle_root(ref self: TContractState, new_root: felt252);
    fn set_vrf_public_key(ref self: TContractState, new_pk_x: felt252, new_pk_y: felt252);
    fn set_showcase_nft(ref self: TContractState, nft_address: ContractAddress);
    fn set_svg_renderer(ref self: TContractState, new_renderer: ContractAddress);
    fn freeze_svg_renderer(ref self: TContractState);
    fn transfer_ownership(ref self: TContractState, new_owner: ContractAddress);
    fn accept_ownership(ref self: TContractState);

    // TESTNET-ONLY: remove before mainnet
    fn testnet_advance_days(ref self: TContractState, days: u8);
}

#[starknet::contract]
pub mod LootShowcase {
    use core::dict::Felt252Dict;
    use core::num::traits::Zero;
    use starknet::eth_address::EthAddress;
    use starknet::storage::{
        Map, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::syscalls::get_block_hash_syscall;
    use starknet::{
        ContractAddress, SyscallResultTrait, get_block_number, get_block_timestamp,
        get_caller_address, get_contract_address, get_tx_info,
    };
    use crate::alignment::{
        compute_eligibility_leaf, compute_starknet_eligibility_leaf,
        verify_evm_alignment_signature, verify_poseidon_merkle_proof,
        verify_starknet_alignment_signature,
    };
    use crate::forge::{resolve_forge_recipe, validate_forge_recipe};
    use crate::gacha::{expand_pack_skeletons, resolve_skeleton_badge_id, validate_pack_bias};
    use crate::showcase_nft::{IShowcaseNFTDispatcher, IShowcaseNFTDispatcherTrait};
    use crate::standards::{
        IERC1155_ID, IERC1155_METADATA_URI_ID, ISRC5_ID, check_on_erc1155_batch_received,
        check_on_erc1155_received,
    };
    use crate::svg_renderer::{
        IShowcaseSvgRendererDispatcher, IShowcaseSvgRendererDispatcherTrait,
    };
    use crate::synergy::{calculate_claimable_yield, set_showcase_slot, swap_showcase_slots_in_grid};
    use crate::types::{
        BASE_FAUCET_INK, CALENDAR_DAYS, HOLDER_MULT_CAP_BPS, MAX_BATCH_SIZE, MAX_STARTER_INK,
        MAX_STARTER_PACKS, NUM_BADGE_IDS, PACK_ADVENTURER, PACK_DEGEN, PACK_EXPLORER,
        POST_SEASON_DURATION_SECS, PackStash, PendingForgeCommit, PendingPackCommit, PlayerState,
        SEASON_DAYS, SEASON_DURATION_SECS, SECONDS_PER_DAY, ShowcaseGrid, ShowcaseSlot,
        WILDCARD_PROJECT, WILDCARD_SHAPE, combine_holder_mult_bps,
        compute_effective_faucet_holder_bps, compute_next_season_week_streak, decode_badge_id,
        effective_holder_bps, empty_pending_forge_commit, empty_pending_pack_commit,
        encode_badge_id, get_inscribe_cost, get_pack_cost, is_wildcard_id,
    };
    use crate::vrf::{
        VRF_FALLBACK_BLOCKS, VRF_KIND_FORGE, VRF_KIND_PACK, VrfProof, assert_valid_vrf_public_key,
        compute_fallback_entropy, compute_forge_payload_hash, compute_pack_payload_hash,
        compute_vrf_input_hash, pack_forge_recipe, unpack_forge_recipe, verify_ecvrf_proof,
    };
    use super::PlayerSnapshot;

    #[storage]
    struct Storage {
        owner: ContractAddress,
        pending_owner: ContractAddress,
        season_start_timestamp: u64,
        season_end_timestamp: u64,
        post_season_end_timestamp: u64,
        reentrancy_locked: bool,
        eligibility_merkle_root: felt252,
        starknet_eligibility_merkle_root: felt252,
        vrf_pk_x: felt252,
        vrf_pk_y: felt252,
        svg_renderer: ContractAddress,
        svg_renderer_frozen: bool,
        showcase_nft: ContractAddress,
        commit_counters: Map<ContractAddress, u64>,
        pending_pack_commits: Map<ContractAddress, PendingPackCommit>,
        pending_forge_commits: Map<ContractAddress, PendingForgeCommit>,
        pending_forge_recipes: Map<(ContractAddress, u8), u64>,
        player_states: Map<ContractAddress, PlayerState>,
        showcase_grids: Map<ContractAddress, ShowcaseGrid>,
        pack_stashes: Map<ContractAddress, PackStash>,
        forge_nonces: Map<ContractAddress, u64>,
        badge_balances: Map<(ContractAddress, u16), u32>,
        operator_approvals: Map<(ContractAddress, ContractAddress), bool>,
        claimed_evm_addresses: Map<EthAddress, bool>,
        claimed_starknet_addresses: Map<ContractAddress, bool>,
        player_day_offsets: Map<ContractAddress, u16>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        WalletAligned: WalletAligned,
        StarknetWalletAligned: StarknetWalletAligned,
        FaucetClaimed: FaucetClaimed,
        CalendarDayClaimed: CalendarDayClaimed,
        PacksPurchased: PacksPurchased,
        PackOpenCommitted: PackOpenCommitted,
        PacksOpened: PacksOpened,
        ForgeCommitted: ForgeCommitted,
        BadgeForged: BadgeForged,
        SlotInscribed: SlotInscribed,
        TransferSingle: TransferSingle,
        TransferBatch: TransferBatch,
        ApprovalForAll: ApprovalForAll,
        ShowcaseSlotsSwapped: ShowcaseSlotsSwapped,
        ShowcaseMinted: ShowcaseMinted,
        ShowcaseNftSet: ShowcaseNftSet,
        SvgRendererUpdated: SvgRendererUpdated,
        SvgRendererFrozen: SvgRendererFrozen,
        EligibilityMerkleRootUpdated: EligibilityMerkleRootUpdated,
        VrfPublicKeyUpdated: VrfPublicKeyUpdated,
        OwnershipTransferStarted: OwnershipTransferStarted,
        OwnershipTransferred: OwnershipTransferred,
        TestnetDaysAdvanced: TestnetDaysAdvanced,
    }

    #[derive(Drop, starknet::Event)]
    pub struct WalletAligned {
        #[key]
        pub player: ContractAddress,
        pub evm_address: EthAddress,
        pub holder_mult_bps: u16,
        pub starter_ink: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct StarknetWalletAligned {
        #[key]
        pub player: ContractAddress,
        pub starknet_wallet: ContractAddress,
        pub added_mult_bps: u16,
        pub combined_mult_bps: u16,
        pub starter_ink: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct FaucetClaimed {
        #[key]
        pub player: ContractAddress,
        pub day: u8,
        pub streak: u8,
        pub total_claimed: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct CalendarDayClaimed {
        #[key]
        pub player: ContractAddress,
        pub day: u8,
    }

    #[derive(Drop, starknet::Event)]
    pub struct PacksPurchased {
        #[key]
        pub player: ContractAddress,
        pub pack_type: u8,
        pub count: u32,
        pub total_cost: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct PackOpenCommitted {
        #[key]
        pub player: ContractAddress,
        pub commit_id: u64,
        pub commit_block: u64,
        pub pack_type: u8,
        pub count: u32,
        pub bias: u8,
        pub base_nonce: u32,
    }

    #[derive(Drop, starknet::Event)]
    pub struct PacksOpened {
        #[key]
        pub player: ContractAddress,
        pub pack_type: u8,
        pub count: u32,
        pub bias: u8,
        pub badge_ids: Span<u16>,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ForgeCommitted {
        #[key]
        pub player: ContractAddress,
        pub commit_id: u64,
        pub commit_block: u64,
        pub recipe_count: u8,
        pub base_nonce: u64,
        pub recipes_hash: felt252,
    }

    #[derive(Drop, starknet::Event)]
    pub struct BadgeForged {
        #[key]
        pub player: ContractAddress,
        pub b1: u16,
        pub b2: u16,
        pub b3: u16,
        pub output_badge_id: u16,
        pub ink_cost: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct SlotInscribed {
        #[key]
        pub player: ContractAddress,
        pub slot_id: u8,
        pub badge_id: u16,
        pub ink_cost: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct TransferSingle {
        #[key]
        pub operator: ContractAddress,
        #[key]
        pub from: ContractAddress,
        #[key]
        pub to: ContractAddress,
        pub id: u256,
        pub value: u256,
    }

    #[derive(Drop, starknet::Event)]
    pub struct TransferBatch {
        #[key]
        pub operator: ContractAddress,
        #[key]
        pub from: ContractAddress,
        #[key]
        pub to: ContractAddress,
        pub ids: Span<u256>,
        pub values: Span<u256>,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ApprovalForAll {
        #[key]
        pub owner: ContractAddress,
        #[key]
        pub operator: ContractAddress,
        pub approved: bool,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ShowcaseSlotsSwapped {
        #[key]
        pub player: ContractAddress,
        pub slot_a: u8,
        pub slot_b: u8,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ShowcaseMinted {
        #[key]
        pub player: ContractAddress,
        pub token_id: u256,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ShowcaseNftSet {
        pub nft_address: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct SvgRendererUpdated {
        pub old_renderer: ContractAddress,
        pub new_renderer: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct SvgRendererFrozen {
        pub renderer: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct EligibilityMerkleRootUpdated {
        #[key]
        pub lane: felt252,
        pub old_root: felt252,
        pub new_root: felt252,
    }

    #[derive(Drop, starknet::Event)]
    pub struct VrfPublicKeyUpdated {
        pub old_pk_x: felt252,
        pub old_pk_y: felt252,
        pub new_pk_x: felt252,
        pub new_pk_y: felt252,
    }

    #[derive(Drop, starknet::Event)]
    pub struct OwnershipTransferStarted {
        #[key]
        pub previous_owner: ContractAddress,
        #[key]
        pub pending_owner: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct OwnershipTransferred {
        #[key]
        pub previous_owner: ContractAddress,
        #[key]
        pub new_owner: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct TestnetDaysAdvanced {
        #[key]
        pub player: ContractAddress,
        pub days_added: u8,
        pub total_offset: u16,
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        owner: ContractAddress,
        season_start_timestamp: u64,
        eligibility_merkle_root: felt252,
        starknet_eligibility_merkle_root: felt252,
        vrf_public_key_x: felt252,
        vrf_public_key_y: felt252,
        svg_renderer: ContractAddress,
    ) {
        assert(!owner.is_zero(), 'Invalid owner address');
        assert(!svg_renderer.is_zero(), 'Invalid renderer address');
        let _ = assert_valid_vrf_public_key(vrf_public_key_x, vrf_public_key_y);
        self.owner.write(owner);
        self.pending_owner.write(Zero::zero());
        self.season_start_timestamp.write(season_start_timestamp);
        self.season_end_timestamp.write(season_start_timestamp + SEASON_DURATION_SECS);
        self
            .post_season_end_timestamp
            .write(season_start_timestamp + SEASON_DURATION_SECS + POST_SEASON_DURATION_SECS);
        self.reentrancy_locked.write(false);
        self.eligibility_merkle_root.write(eligibility_merkle_root);
        self.starknet_eligibility_merkle_root.write(starknet_eligibility_merkle_root);
        self.vrf_pk_x.write(vrf_public_key_x);
        self.vrf_pk_y.write(vrf_public_key_y);
        self.svg_renderer.write(svg_renderer);
        self.svg_renderer_frozen.write(false);
        self.showcase_nft.write(Zero::zero());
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

        fn assert_starter_reward_caps(
            self: @ContractState,
            starter_ink: u64,
            starter_exp: u32,
            starter_adv: u32,
            starter_deg: u32,
        ) {
            assert(
                starter_ink <= MAX_STARTER_INK
                    && starter_exp <= MAX_STARTER_PACKS
                    && starter_adv <= MAX_STARTER_PACKS
                    && starter_deg <= MAX_STARTER_PACKS,
                'Starter reward exceeds cap',
            );
        }

        fn effective_timestamp_for(self: @ContractState, player: ContractAddress) -> u64 {
            let offset_days: u64 = self.player_day_offsets.read(player).into();
            get_block_timestamp() + offset_days * SECONDS_PER_DAY
        }

        fn assert_season_active_for(self: @ContractState, player: ContractAddress) {
            let now = self.effective_timestamp_for(player);
            assert(now >= self.season_start_timestamp.read(), 'Season has not started');
            assert(now < self.season_end_timestamp.read(), 'Season frozen at Day 50');
        }

        fn current_season_day(self: @ContractState) -> u8 {
            let now = get_block_timestamp();
            let start = self.season_start_timestamp.read();
            if now < start {
                return 0;
            }
            let day_idx = (now - start) / SECONDS_PER_DAY + 1;
            let season_max: u64 = SEASON_DAYS.into();
            if day_idx >= season_max {
                SEASON_DAYS
            } else {
                day_idx.try_into().unwrap()
            }
        }

        fn current_season_day_for(self: @ContractState, player: ContractAddress) -> u8 {
            let now = self.effective_timestamp_for(player);
            let start = self.season_start_timestamp.read();
            if now < start {
                return 0;
            }
            let day_idx = (now - start) / SECONDS_PER_DAY + 1;
            let season_max: u64 = SEASON_DAYS.into();
            if day_idx >= season_max {
                SEASON_DAYS
            } else {
                day_idx.try_into().unwrap()
            }
        }

        fn effective_showcase_owner(self: @ContractState, token_id: u256) -> ContractAddress {
            let creator_felt: felt252 = token_id.try_into().expect('Invalid showcase token id');
            let creator: ContractAddress = creator_felt.try_into().expect('Invalid creator');
            let state = self.player_states.read(creator);
            if !state.showcase_minted {
                return Zero::zero();
            }
            let nft_addr = self.showcase_nft.read();
            if nft_addr.is_zero() {
                return creator;
            }
            IShowcaseNFTDispatcher { contract_address: nft_addr }.owner_of(token_id)
        }

        fn pow2_u64(self: @ContractState, exp: u8) -> u64 {
            let mut res: u64 = 1;
            let mut i: u8 = 0;
            while i < exp {
                res *= 2;
                i += 1;
            }
            res
        }

        fn pack_msg_hash(self: @ContractState, player: ContractAddress, commit: PendingPackCommit) -> felt252 {
            let payload_hash = compute_pack_payload_hash(
                commit.pack_type, commit.count, commit.bias, commit.base_nonce,
            );
            compute_vrf_input_hash(
                get_contract_address(),
                get_tx_info().unbox().chain_id,
                player,
                VRF_KIND_PACK,
                commit.commit_id,
                commit.commit_block,
                payload_hash,
            )
        }

        fn forge_msg_hash(
            self: @ContractState,
            player: ContractAddress,
            commit: PendingForgeCommit,
            recipes: Span<(u16, u16, u16)>,
        ) -> felt252 {
            let payload_hash = compute_forge_payload_hash(commit.base_nonce, recipes);
            compute_vrf_input_hash(
                get_contract_address(),
                get_tx_info().unbox().chain_id,
                player,
                VRF_KIND_FORGE,
                commit.commit_id,
                commit.commit_block,
                payload_hash,
            )
        }

        fn load_pending_forge_recipes(
            self: @ContractState, player: ContractAddress, recipe_count: u8,
        ) -> Array<(u16, u16, u16)> {
            let mut recipes: Array<(u16, u16, u16)> = array![];
            let mut i: u8 = 0;
            while i < recipe_count {
                let packed = self.pending_forge_recipes.read((player, i));
                recipes.append(unpack_forge_recipe(packed));
                i += 1;
            }
            recipes
        }

        fn settle_pack_commit(
            ref self: ContractState,
            player: ContractAddress,
            commit: PendingPackCommit,
            entropy: felt252,
        ) -> Array<u16> {
            // CEI: clear pending commit before minting badges and emitting events
            self.pending_pack_commits.write(player, empty_pending_pack_commit());

            let player_felt: felt252 = player.into();
            let mut counts: Felt252Dict<u32> = Default::default();
            let mut unique_ids: Array<u16> = array![];
            let mut pulls: Array<u16> = array![];

            let mut p: u32 = 0;
            while p < commit.count {
                let skeletons = expand_pack_skeletons(
                    entropy, player_felt, commit.pack_type, commit.base_nonce + p,
                );
                let mut s: usize = 0;
                while s < 5 {
                    let badge_id = resolve_skeleton_badge_id(
                        *skeletons.at(s), commit.pack_type, commit.bias,
                    );
                    pulls.append(badge_id);

                    let key: felt252 = badge_id.into();
                    let prev = counts.get(key);
                    if prev == 0 {
                        unique_ids.append(badge_id);
                    }
                    counts.insert(key, prev + 1);
                    s += 1;
                }
                p += 1;
            }

            let mut batch_ids: Array<u256> = array![];
            let mut batch_vals: Array<u256> = array![];
            let mut u: usize = 0;
            while u < unique_ids.len() {
                let id = *unique_ids.at(u);
                let delta = counts.get(id.into());
                self.add_badge_balance(player, id, delta);
                batch_ids.append(id.into());
                batch_vals.append(delta.into());
                u += 1;
            }

            if batch_ids.len() > 0 {
                self
                    .emit(
                        TransferBatch {
                            operator: get_caller_address(),
                            from: Zero::zero(),
                            to: player,
                            ids: batch_ids.span(),
                            values: batch_vals.span(),
                        },
                    );
            }

            self
                .emit(
                    PacksOpened {
                        player,
                        pack_type: commit.pack_type,
                        count: commit.count,
                        bias: commit.bias,
                        badge_ids: pulls.span(),
                    },
                );
            pulls
        }

        fn settle_forge_commit(
            ref self: ContractState,
            player: ContractAddress,
            commit: PendingForgeCommit,
            recipes: Span<(u16, u16, u16)>,
            entropy: felt252,
        ) -> Array<u16> {
            // CEI: clear pending commit & recipe slots before crediting outputs
            self.pending_forge_commits.write(player, empty_pending_forge_commit());
            let mut c: u8 = 0;
            while c < commit.recipe_count {
                self.pending_forge_recipes.write((player, c), 0);
                c += 1;
            }

            let operator = get_caller_address();
            let player_felt: felt252 = player.into();
            let mut outputs: Array<u16> = array![];
            let mut i: usize = 0;
            while i < recipes.len() {
                let (b1, b2, b3) = *recipes.at(i);
                let res = resolve_forge_recipe(
                    b1, b2, b3, entropy, player_felt, commit.base_nonce + i.into(),
                );
                self.add_badge_balance(player, res.output_badge_id, 1);
                self
                    .emit(
                        TransferSingle {
                            operator,
                            from: Zero::zero(),
                            to: player,
                            id: res.output_badge_id.into(),
                            value: 1,
                        },
                    );
                outputs.append(res.output_badge_id);
                self
                    .emit(
                        BadgeForged {
                            player,
                            b1,
                            b2,
                            b3,
                            output_badge_id: res.output_badge_id,
                            ink_cost: res.ink_cost,
                        },
                    );
                i += 1;
            }
            outputs
        }

        fn add_badge_balance(
            ref self: ContractState, player: ContractAddress, badge_id: u16, delta: u32,
        ) {
            let cur = self.badge_balances.read((player, badge_id));
            self.badge_balances.write((player, badge_id), cur + delta);
        }

        fn sub_badge_balance(
            ref self: ContractState, player: ContractAddress, badge_id: u16, delta: u32,
        ) {
            let cur = self.badge_balances.read((player, badge_id));
            assert(cur >= delta, 'Insufficient badge balance');
            self.badge_balances.write((player, badge_id), cur - delta);
        }

        fn burn_three_badges(
            ref self: ContractState, player: ContractAddress, b1: u16, b2: u16, b3: u16,
        ) {
            if b1 == b2 && b2 == b3 {
                self.sub_badge_balance(player, b1, 3);
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b1.into(), value: 3,
                        },
                    );
            } else if b1 == b2 {
                self.sub_badge_balance(player, b1, 2);
                self.sub_badge_balance(player, b3, 1);
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b1.into(), value: 2,
                        },
                    );
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b3.into(), value: 1,
                        },
                    );
            } else if b1 == b3 {
                self.sub_badge_balance(player, b1, 2);
                self.sub_badge_balance(player, b2, 1);
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b1.into(), value: 2,
                        },
                    );
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b2.into(), value: 1,
                        },
                    );
            } else if b2 == b3 {
                self.sub_badge_balance(player, b2, 2);
                self.sub_badge_balance(player, b1, 1);
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b2.into(), value: 2,
                        },
                    );
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b1.into(), value: 1,
                        },
                    );
            } else {
                self.sub_badge_balance(player, b1, 1);
                self.sub_badge_balance(player, b2, 1);
                self.sub_badge_balance(player, b3, 1);
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b1.into(), value: 1,
                        },
                    );
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b2.into(), value: 1,
                        },
                    );
                self
                    .emit(
                        TransferSingle {
                            operator: player, from: player, to: Zero::zero(), id: b3.into(), value: 1,
                        },
                    );
            }
        }

        fn assert_erc1155_transfer_allowed(
            self: @ContractState, from: ContractAddress, to: ContractAddress,
        ) {
            assert(!to.is_zero(), 'Transfer to zero address');
            let caller = get_caller_address();
            assert(
                caller == from || self.operator_approvals.read((from, caller)), 'Not authorized',
            );
            let start = self.season_start_timestamp.read();
            let end = self.season_end_timestamp.read();
            let from_now = self.effective_timestamp_for(from);
            let to_now = self.effective_timestamp_for(to);
            assert(from_now >= start && to_now >= start, 'Season has not started');
            assert(from_now < end && to_now < end, 'Badge trading closed');
        }
    }

    #[abi(embed_v0)]
    impl LootShowcaseImpl of super::ILootShowcase<ContractState> {
        fn supports_interface(self: @ContractState, interface_id: felt252) -> bool {
            interface_id == ISRC5_ID
                || interface_id == IERC1155_ID
                || interface_id == IERC1155_METADATA_URI_ID
        }

        fn name(self: @ContractState) -> ByteArray {
            "Loot Showcase Badges"
        }

        fn symbol(self: @ContractState) -> ByteArray {
            "LSBADGE"
        }

        fn uri(self: @ContractState, token_id: u256) -> ByteArray {
            let badge_id: u16 = token_id.try_into().expect('Invalid badge id');
            assert(badge_id < NUM_BADGE_IDS, 'Invalid badge id');
            let renderer = IShowcaseSvgRendererDispatcher {
                contract_address: self.svg_renderer.read(),
            };
            renderer.render_badge_token_uri(badge_id)
        }

        fn get_svg_renderer(self: @ContractState) -> ContractAddress {
            self.svg_renderer.read()
        }

        fn is_svg_renderer_frozen(self: @ContractState) -> bool {
            self.svg_renderer_frozen.read()
        }

        fn get_showcase_nft(self: @ContractState) -> ContractAddress {
            self.showcase_nft.read()
        }

        fn get_showcase_render_data(
            self: @ContractState, player: ContractAddress,
        ) -> (ShowcaseGrid, u64, bool, ContractAddress) {
            let grid = self.showcase_grids.read(player);
            let yield_val = calculate_claimable_yield(grid);
            let shiny = self.player_states.read(player).shiny;
            (grid, yield_val, shiny, self.svg_renderer.read())
        }

        fn get_season_info(self: @ContractState) -> (u64, u64, u8, felt252) {
            (
                self.season_start_timestamp.read(),
                self.season_end_timestamp.read(),
                self.current_season_day(),
                self.eligibility_merkle_root.read(),
            )
        }

        fn get_post_season_end_timestamp(self: @ContractState) -> u64 {
            self.post_season_end_timestamp.read()
        }

        fn get_owner(self: @ContractState) -> ContractAddress {
            self.owner.read()
        }

        fn get_pending_owner(self: @ContractState) -> ContractAddress {
            self.pending_owner.read()
        }

        fn get_vrf_public_key(self: @ContractState) -> (felt252, felt252) {
            (self.vrf_pk_x.read(), self.vrf_pk_y.read())
        }

        fn get_pending_pack_commit(
            self: @ContractState, player: ContractAddress,
        ) -> PendingPackCommit {
            self.pending_pack_commits.read(player)
        }

        fn get_pending_forge_commit(
            self: @ContractState, player: ContractAddress,
        ) -> (PendingForgeCommit, Array<(u16, u16, u16)>) {
            let commit = self.pending_forge_commits.read(player);
            let recipes = self.load_pending_forge_recipes(player, commit.recipe_count);
            (commit, recipes)
        }

        fn get_starknet_merkle_root(self: @ContractState) -> felt252 {
            self.starknet_eligibility_merkle_root.read()
        }

        fn is_evm_aligned(self: @ContractState, evm_address: EthAddress) -> bool {
            self.claimed_evm_addresses.read(evm_address)
        }

        fn is_starknet_aligned(self: @ContractState, starknet_wallet: ContractAddress) -> bool {
            self.claimed_starknet_addresses.read(starknet_wallet)
        }

        fn get_player_snapshot(self: @ContractState, player: ContractAddress) -> PlayerSnapshot {
            let mut state = self.player_states.read(player);
            state.holder_mult_bps = effective_holder_bps(state);
            let showcase = self.showcase_grids.read(player);
            let pack_stash = self.pack_stashes.read(player);
            let daily_showcase_yield = calculate_claimable_yield(showcase);
            let player_felt: felt252 = player.into();
            let token_id: u256 = player_felt.into();
            PlayerSnapshot {
                state,
                showcase,
                pack_stash,
                daily_showcase_yield,
                current_season_day: self.current_season_day_for(player),
                showcase_owner: self.effective_showcase_owner(token_id),
            }
        }

        fn get_showcase_yield(self: @ContractState, player: ContractAddress) -> u64 {
            calculate_claimable_yield(self.showcase_grids.read(player))
        }

        fn get_badge_balances(self: @ContractState, player: ContractAddress) -> Array<(u16, u32)> {
            let mut list: Array<(u16, u32)> = array![];
            let mut id: u16 = 0;
            while id < NUM_BADGE_IDS {
                let bal = self.badge_balances.read((player, id));
                if bal > 0 {
                    list.append((id, bal));
                }
                id += 1;
            }
            list
        }

        fn balance_of(self: @ContractState, account: ContractAddress, id: u256) -> u256 {
            let badge_id: u16 = id.try_into().expect('Invalid badge id');
            assert(badge_id < NUM_BADGE_IDS, 'Invalid badge id');
            self.badge_balances.read((account, badge_id)).into()
        }

        fn balance_of_batch(
            self: @ContractState, accounts: Span<ContractAddress>, ids: Span<u256>,
        ) -> Span<u256> {
            assert(accounts.len() == ids.len(), 'Length mismatch');
            let mut out: Array<u256> = array![];
            let mut i: usize = 0;
            while i < accounts.len() {
                out.append(self.balance_of(*accounts.at(i), *ids.at(i)));
                i += 1;
            }
            out.span()
        }

        fn is_approved_for_all(
            self: @ContractState, account: ContractAddress, operator: ContractAddress,
        ) -> bool {
            self.operator_approvals.read((account, operator))
        }

        fn set_approval_for_all(
            ref self: ContractState, operator: ContractAddress, approved: bool,
        ) {
            self.acquire_reentrancy_lock();
            let caller = get_caller_address();
            assert(caller != operator, 'Cannot approve self');
            self.operator_approvals.write((caller, operator), approved);
            self.emit(ApprovalForAll { owner: caller, operator, approved });
            self.release_reentrancy_lock();
        }

        fn safe_transfer_from(
            ref self: ContractState,
            from: ContractAddress,
            to: ContractAddress,
            id: u256,
            value: u256,
            data: Span<felt252>,
        ) {
            self.acquire_reentrancy_lock();
            self.assert_erc1155_transfer_allowed(from, to);
            let badge_id: u16 = id.try_into().expect('Invalid badge id');
            assert(badge_id < NUM_BADGE_IDS, 'Invalid badge id');
            let amount: u32 = value.try_into().expect('Amount overflow');
            self.sub_badge_balance(from, badge_id, amount);
            self.add_badge_balance(to, badge_id, amount);
            let caller = get_caller_address();
            self.emit(TransferSingle { operator: caller, from, to, id, value });
            assert(
                check_on_erc1155_received(caller, from, to, id, value, data),
                'ERC1155: invalid receiver',
            );
            self.release_reentrancy_lock();
        }

        fn safe_batch_transfer_from(
            ref self: ContractState,
            from: ContractAddress,
            to: ContractAddress,
            ids: Span<u256>,
            values: Span<u256>,
            data: Span<felt252>,
        ) {
            self.acquire_reentrancy_lock();
            assert(ids.len() == values.len(), 'Length mismatch');
            self.assert_erc1155_transfer_allowed(from, to);

            let mut i: usize = 0;
            while i < ids.len() {
                let id = *ids.at(i);
                let val = *values.at(i);
                let badge_id: u16 = id.try_into().expect('Invalid badge id');
                assert(badge_id < NUM_BADGE_IDS, 'Invalid badge id');
                let amount: u32 = val.try_into().expect('Amount overflow');
                self.sub_badge_balance(from, badge_id, amount);
                self.add_badge_balance(to, badge_id, amount);
                i += 1;
            }

            let caller = get_caller_address();
            self.emit(TransferBatch { operator: caller, from, to, ids, values });
            assert(
                check_on_erc1155_batch_received(caller, from, to, ids, values, data),
                'ERC1155: invalid receiver',
            );
            self.release_reentrancy_lock();
        }

        fn balanceOf(self: @ContractState, account: ContractAddress, tokenId: u256) -> u256 {
            self.balance_of(account, tokenId)
        }

        fn balanceOfBatch(
            self: @ContractState, accounts: Span<ContractAddress>, tokenIds: Span<u256>,
        ) -> Span<u256> {
            self.balance_of_batch(accounts, tokenIds)
        }

        fn isApprovedForAll(
            self: @ContractState, owner: ContractAddress, operator: ContractAddress,
        ) -> bool {
            self.is_approved_for_all(owner, operator)
        }

        fn setApprovalForAll(ref self: ContractState, operator: ContractAddress, approved: bool) {
            self.set_approval_for_all(operator, approved);
        }

        fn safeTransferFrom(
            ref self: ContractState,
            from: ContractAddress,
            to: ContractAddress,
            tokenId: u256,
            value: u256,
            data: Span<felt252>,
        ) {
            self.safe_transfer_from(from, to, tokenId, value, data);
        }

        fn safeBatchTransferFrom(
            ref self: ContractState,
            from: ContractAddress,
            to: ContractAddress,
            tokenIds: Span<u256>,
            values: Span<u256>,
            data: Span<felt252>,
        ) {
            self.safe_batch_transfer_from(from, to, tokenIds, values, data);
        }

        fn owner_of_showcase(self: @ContractState, token_id: u256) -> ContractAddress {
            self.effective_showcase_owner(token_id)
        }

        fn align_evm_wallet(
            ref self: ContractState,
            evm_address: EthAddress,
            sig_r: u256,
            sig_s: u256,
            y_parity: bool,
            mult_bps: u16,
            starter_ink: u64,
            starter_exp: u32,
            starter_adv: u32,
            starter_deg: u32,
            merkle_proof: Span<felt252>,
        ) {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            let mut state = self.player_states.read(player);
            assert(!state.aligned, 'Player already aligned');
            assert(!self.claimed_evm_addresses.read(evm_address), 'EVM wallet already claimed');
            assert(
                mult_bps >= 10000 && mult_bps <= HOLDER_MULT_CAP_BPS, 'Invalid holder multiplier',
            );
            self.assert_starter_reward_caps(starter_ink, starter_exp, starter_adv, starter_deg);

            let chain_id = get_tx_info().unbox().chain_id;
            verify_evm_alignment_signature(
                evm_address, player, get_contract_address(), chain_id, sig_r, sig_s, y_parity,
            );

            let leaf = compute_eligibility_leaf(
                evm_address, mult_bps, starter_ink, starter_exp, starter_adv, starter_deg,
            );
            let root = self.eligibility_merkle_root.read();
            assert(verify_poseidon_merkle_proof(leaf, merkle_proof, root), 'Invalid Merkle proof');

            self.claimed_evm_addresses.write(evm_address, true);

            let combined_mult_bps = combine_holder_mult_bps(effective_holder_bps(state), mult_bps);
            state.aligned = true;
            state.holder_mult_bps = combined_mult_bps;
            state.ink_balance += starter_ink;
            self.player_states.write(player, state);

            if starter_exp > 0 || starter_adv > 0 || starter_deg > 0 {
                let mut stash = self.pack_stashes.read(player);
                stash.explorer_packs += starter_exp;
                stash.adventurer_packs += starter_adv;
                stash.degen_packs += starter_deg;
                self.pack_stashes.write(player, stash);
            }

            self
                .emit(
                    WalletAligned {
                        player,
                        evm_address,
                        holder_mult_bps: combined_mult_bps,
                        starter_ink,
                    },
                );
            self.release_reentrancy_lock();
        }

        fn align_starknet_wallet(
            ref self: ContractState,
            starknet_wallet: ContractAddress,
            signature: Span<felt252>,
            mult_bps: u16,
            starter_ink: u64,
            starter_exp: u32,
            starter_adv: u32,
            starter_deg: u32,
            merkle_proof: Span<felt252>,
        ) {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            assert(!self.player_states.read(player).starknet_aligned, 'Starknet lane already aligned');
            assert(!starknet_wallet.is_zero(), 'Invalid Starknet wallet');
            assert(
                !self.claimed_starknet_addresses.read(starknet_wallet),
                'Starknet wallet already claimed',
            );
            assert(
                mult_bps >= 10000 && mult_bps <= HOLDER_MULT_CAP_BPS, 'Invalid holder multiplier',
            );
            self.assert_starter_reward_caps(starter_ink, starter_exp, starter_adv, starter_deg);

            // Verify Merkle proof BEFORE calling external SRC6 wallet (blocks arbitrary calls)
            let leaf = compute_starknet_eligibility_leaf(
                starknet_wallet, mult_bps, starter_ink, starter_exp, starter_adv, starter_deg,
            );
            let root = self.starknet_eligibility_merkle_root.read();
            assert(verify_poseidon_merkle_proof(leaf, merkle_proof, root), 'Invalid Merkle proof');

            // Checks-Effects-Interactions: mark claimed BEFORE external SRC6 call
            self.claimed_starknet_addresses.write(starknet_wallet, true);

            let chain_id = get_tx_info().unbox().chain_id;
            verify_starknet_alignment_signature(
                starknet_wallet, player, get_contract_address(), chain_id, signature,
            );

            // Re-read state and stash FRESH after external call
            let mut state = self.player_states.read(player);
            let combined_mult_bps = combine_holder_mult_bps(effective_holder_bps(state), mult_bps);
            state.starknet_aligned = true;
            state.holder_mult_bps = combined_mult_bps;
            state.ink_balance += starter_ink;
            self.player_states.write(player, state);

            if starter_exp > 0 || starter_adv > 0 || starter_deg > 0 {
                let mut stash = self.pack_stashes.read(player);
                stash.explorer_packs += starter_exp;
                stash.adventurer_packs += starter_adv;
                stash.degen_packs += starter_deg;
                self.pack_stashes.write(player, stash);
            }

            self
                .emit(
                    StarknetWalletAligned {
                        player,
                        starknet_wallet,
                        added_mult_bps: mult_bps,
                        combined_mult_bps,
                        starter_ink,
                    },
                );
            self.release_reentrancy_lock();
        }

        fn claim_daily_faucet(ref self: ContractState) -> u64 {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            let day = self.current_season_day_for(player);
            assert(day >= 1, 'Season not started');

            let mut state = self.player_states.read(player);
            assert(state.last_claim_day < day, 'Already claimed today');

            if state.first_claim_day == 0 {
                state.first_claim_day = day;
            }
            let next_checkins: u8 = state.total_checkins + 1;
            let next_streak = compute_next_season_week_streak(
                state.current_streak, state.last_claim_day, day,
            );
            let raw_streak_pct: u64 = next_streak.into() * 10;
            let streak_bonus_pct: u64 = if raw_streak_pct > 60 {
                60
            } else {
                raw_streak_pct
            };
            let base_holder_bps = effective_holder_bps(state);
            let eff_holder_bps: u64 = compute_effective_faucet_holder_bps(
                base_holder_bps, state.first_claim_day, next_checkins,
            )
                .into();
            let total_mult_bps: u64 =
                eff_holder_bps + streak_bonus_pct * 100 + state.calendar_boost_pct.into() * 100;
            let faucet_base = (BASE_FAUCET_INK * total_mult_bps) / 10000;

            let showcase_yield = calculate_claimable_yield(self.showcase_grids.read(player));
            let total_claimed = faucet_base + showcase_yield;

            state.ink_balance += total_claimed;
            state.last_claim_day = day;
            state.current_streak = next_streak;
            state.total_checkins = next_checkins;
            self.player_states.write(player, state);

            self.emit(FaucetClaimed { player, day, streak: next_streak, total_claimed });
            self.release_reentrancy_lock();
            total_claimed
        }

        fn claim_calendar_day(ref self: ContractState, day: u8) {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            assert(day >= 1 && day <= CALENDAR_DAYS, 'Invalid calendar day');

            let mut state = self.player_states.read(player);
            assert(day <= state.total_checkins, 'Calendar day locked');
            let bit = self.pow2_u64(day - 1);
            assert((state.calendar_claimed_mask & bit) == 0, 'Already claimed calendar day');

            if day == 2 || day == 5 || day == 9 || day == 14 || day == 22 {
                state.calendar_boost_pct += 5;
            } else if day == 3 || day == 11 {
                let mut stash = self.pack_stashes.read(player);
                stash.adventurer_packs += 1;
                self.pack_stashes.write(player, stash);
            } else if day == 8 || day == 28 {
                let mut stash = self.pack_stashes.read(player);
                stash.explorer_packs += 2;
                self.pack_stashes.write(player, stash);
            } else if day == 15 {
                let mut stash = self.pack_stashes.read(player);
                stash.degen_packs += 1;
                self.pack_stashes.write(player, stash);
            } else if day == 6 {
                let wc_id = encode_badge_id(4, WILDCARD_PROJECT, WILDCARD_SHAPE);
                self.add_badge_balance(player, wc_id, 1);
                self
                    .emit(
                        TransferSingle {
                            operator: player,
                            from: Zero::zero(),
                            to: player,
                            id: wc_id.into(),
                            value: 1,
                        },
                    );
            } else if day == 12 {
                let wc_id = encode_badge_id(3, WILDCARD_PROJECT, WILDCARD_SHAPE);
                self.add_badge_balance(player, wc_id, 1);
                self
                    .emit(
                        TransferSingle {
                            operator: player,
                            from: Zero::zero(),
                            to: player,
                            id: wc_id.into(),
                            value: 1,
                        },
                    );
            } else if day == 18 {
                let wc_id = encode_badge_id(2, WILDCARD_PROJECT, WILDCARD_SHAPE);
                self.add_badge_balance(player, wc_id, 1);
                self
                    .emit(
                        TransferSingle {
                            operator: player,
                            from: Zero::zero(),
                            to: player,
                            id: wc_id.into(),
                            value: 1,
                        },
                    );
            } else if day == 40 {
                state.shiny = true;
            } else {
                state.ink_balance += 150;
            }

            state.calendar_claimed_mask = state.calendar_claimed_mask | bit;
            self.player_states.write(player, state);

            self.emit(CalendarDayClaimed { player, day });
            self.release_reentrancy_lock();
        }

        fn buy_packs(ref self: ContractState, pack_type: u8, count: u32) {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            assert(count > 0 && count <= MAX_BATCH_SIZE, 'Invalid pack count');

            let total_cost = get_pack_cost(pack_type) * count.into();
            let mut state = self.player_states.read(player);
            assert(state.ink_balance >= total_cost, 'Insufficient INK');

            state.ink_balance -= total_cost;
            self.player_states.write(player, state);

            let mut stash = self.pack_stashes.read(player);
            if pack_type == PACK_EXPLORER {
                stash.explorer_packs += count;
            } else if pack_type == PACK_ADVENTURER {
                stash.adventurer_packs += count;
            } else if pack_type == PACK_DEGEN {
                stash.degen_packs += count;
            } else {
                core::panic_with_felt252('Invalid pack type')
            }
            self.pack_stashes.write(player, stash);

            self.emit(PacksPurchased { player, pack_type, count, total_cost });
            self.release_reentrancy_lock();
        }

        fn commit_open_packs(
            ref self: ContractState, pack_type: u8, count: u32, bias: u8,
        ) -> u64 {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            assert(count > 0 && count <= MAX_BATCH_SIZE, 'Invalid batch size');
            validate_pack_bias(pack_type, bias);
            assert(
                self.pending_pack_commits.read(player).commit_id == 0,
                'Pending pack commit exists',
            );

            let mut stash = self.pack_stashes.read(player);
            let base_nonce: u32 = if pack_type == PACK_EXPLORER {
                assert(stash.explorer_packs >= count, 'Insufficient Explorer packs');
                let n = stash.explorer_nonce;
                stash.explorer_packs -= count;
                stash.explorer_nonce += count;
                n
            } else if pack_type == PACK_ADVENTURER {
                assert(stash.adventurer_packs >= count, 'Insufficient Adventurer packs');
                let n = stash.adventurer_nonce;
                stash.adventurer_packs -= count;
                stash.adventurer_nonce += count;
                n
            } else if pack_type == PACK_DEGEN {
                assert(stash.degen_packs >= count, 'Insufficient Degen packs');
                let n = stash.degen_nonce;
                stash.degen_packs -= count;
                stash.degen_nonce += count;
                n
            } else {
                core::panic_with_felt252('Invalid pack type')
            };
            self.pack_stashes.write(player, stash);

            let commit_id = self.commit_counters.read(player) + 1;
            self.commit_counters.write(player, commit_id);
            let commit_block = get_block_number();
            self
                .pending_pack_commits
                .write(
                    player,
                    PendingPackCommit {
                        commit_id, commit_block, pack_type, count, bias, base_nonce,
                    },
                );

            self
                .emit(
                    PackOpenCommitted {
                        player, commit_id, commit_block, pack_type, count, bias, base_nonce,
                    },
                );
            self.release_reentrancy_lock();
            commit_id
        }

        fn reveal_open_packs(
            ref self: ContractState, player: ContractAddress, proof: VrfProof,
        ) -> Array<u16> {
            self.acquire_reentrancy_lock();
            let commit = self.pending_pack_commits.read(player);
            assert(commit.commit_id != 0, 'No pending pack commit');

            let msg_hash = self.pack_msg_hash(player, commit);
            let entropy = verify_ecvrf_proof(
                self.vrf_pk_x.read(), self.vrf_pk_y.read(), msg_hash, proof,
            );
            let pulls = self.settle_pack_commit(player, commit, entropy);
            self.release_reentrancy_lock();
            pulls
        }

        fn reveal_open_packs_fallback(
            ref self: ContractState, player: ContractAddress,
        ) -> Array<u16> {
            self.acquire_reentrancy_lock();
            let commit = self.pending_pack_commits.read(player);
            assert(commit.commit_id != 0, 'No pending pack commit');
            assert(
                get_block_number() >= commit.commit_block + VRF_FALLBACK_BLOCKS,
                'Fallback delay not elapsed',
            );
            let block_hash = get_block_hash_syscall(commit.commit_block + 1).unwrap_syscall();
            assert(block_hash != 0, 'Unavailable block hash');

            let msg_hash = self.pack_msg_hash(player, commit);
            let entropy = compute_fallback_entropy(block_hash, msg_hash);
            let pulls = self.settle_pack_commit(player, commit, entropy);
            self.release_reentrancy_lock();
            pulls
        }

        fn forge_badges(ref self: ContractState, b1: u16, b2: u16, b3: u16) -> u16 {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            let mut state = self.player_states.read(player);
            let nonce = self.forge_nonces.read(player);

            let v = validate_forge_recipe(b1, b2, b3);
            assert(v.is_deterministic, 'Random forge requires commit');
            assert(state.ink_balance >= v.ink_cost, 'Insufficient INK');
            state.ink_balance -= v.ink_cost;
            self.player_states.write(player, state);

            self.burn_three_badges(player, b1, b2, b3);
            self.add_badge_balance(player, v.deterministic_output_id, 1);
            self
                .emit(
                    TransferSingle {
                        operator: player,
                        from: Zero::zero(),
                        to: player,
                        id: v.deterministic_output_id.into(),
                        value: 1,
                    },
                );
            self.forge_nonces.write(player, nonce + 1);

            self
                .emit(
                    BadgeForged {
                        player,
                        b1,
                        b2,
                        b3,
                        output_badge_id: v.deterministic_output_id,
                        ink_cost: v.ink_cost,
                    },
                );
            self.release_reentrancy_lock();
            v.deterministic_output_id
        }

        fn forge_batch(ref self: ContractState, recipes: Span<(u16, u16, u16)>) -> Array<u16> {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            assert(recipes.len() > 0 && recipes.len() <= MAX_BATCH_SIZE, 'Invalid batch size');

            let mut state = self.player_states.read(player);
            let mut nonce = self.forge_nonces.read(player);
            let mut outputs: Array<u16> = array![];

            let mut i: usize = 0;
            while i < recipes.len() {
                let (b1, b2, b3) = *recipes.at(i);
                let v = validate_forge_recipe(b1, b2, b3);
                assert(v.is_deterministic, 'Random forge requires commit');
                assert(state.ink_balance >= v.ink_cost, 'Insufficient INK');
                state.ink_balance -= v.ink_cost;

                self.burn_three_badges(player, b1, b2, b3);
                self.add_badge_balance(player, v.deterministic_output_id, 1);
                self
                    .emit(
                        TransferSingle {
                            operator: player,
                            from: Zero::zero(),
                            to: player,
                            id: v.deterministic_output_id.into(),
                            value: 1,
                        },
                    );
                outputs.append(v.deterministic_output_id);

                self
                    .emit(
                        BadgeForged {
                            player,
                            b1,
                            b2,
                            b3,
                            output_badge_id: v.deterministic_output_id,
                            ink_cost: v.ink_cost,
                        },
                    );
                nonce += 1;
                i += 1;
            }

            self.player_states.write(player, state);
            self.forge_nonces.write(player, nonce);
            self.release_reentrancy_lock();
            outputs
        }

        fn commit_forge(ref self: ContractState, recipes: Span<(u16, u16, u16)>) -> u64 {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            self.assert_season_active_for(player);
            assert(recipes.len() > 0 && recipes.len() <= MAX_BATCH_SIZE, 'Invalid batch size');
            assert(
                self.pending_forge_commits.read(player).commit_id == 0,
                'Pending forge commit exists',
            );

            let mut state = self.player_states.read(player);
            let base_nonce = self.forge_nonces.read(player);
            let recipe_count: u8 = recipes.len().try_into().unwrap();

            let mut i: usize = 0;
            while i < recipes.len() {
                let (b1, b2, b3) = *recipes.at(i);
                let v = validate_forge_recipe(b1, b2, b3);
                assert(state.ink_balance >= v.ink_cost, 'Insufficient INK');
                state.ink_balance -= v.ink_cost;
                self.burn_three_badges(player, b1, b2, b3);
                let idx_u8: u8 = i.try_into().unwrap();
                self.pending_forge_recipes.write((player, idx_u8), pack_forge_recipe(b1, b2, b3));
                i += 1;
            }

            self.player_states.write(player, state);
            self.forge_nonces.write(player, base_nonce + recipes.len().into());

            let commit_id = self.commit_counters.read(player) + 1;
            self.commit_counters.write(player, commit_id);
            let commit_block = get_block_number();
            self
                .pending_forge_commits
                .write(
                    player,
                    PendingForgeCommit { commit_id, commit_block, recipe_count, base_nonce },
                );

            let recipes_hash = compute_forge_payload_hash(base_nonce, recipes);
            self
                .emit(
                    ForgeCommitted {
                        player, commit_id, commit_block, recipe_count, base_nonce, recipes_hash,
                    },
                );
            self.release_reentrancy_lock();
            commit_id
        }

        fn reveal_forge(
            ref self: ContractState, player: ContractAddress, proof: VrfProof,
        ) -> Array<u16> {
            self.acquire_reentrancy_lock();
            let commit = self.pending_forge_commits.read(player);
            assert(commit.commit_id != 0, 'No pending forge commit');
            let recipes = self.load_pending_forge_recipes(player, commit.recipe_count);

            let msg_hash = self.forge_msg_hash(player, commit, recipes.span());
            let entropy = verify_ecvrf_proof(
                self.vrf_pk_x.read(), self.vrf_pk_y.read(), msg_hash, proof,
            );
            let outputs = self.settle_forge_commit(player, commit, recipes.span(), entropy);
            self.release_reentrancy_lock();
            outputs
        }

        fn reveal_forge_fallback(
            ref self: ContractState, player: ContractAddress,
        ) -> Array<u16> {
            self.acquire_reentrancy_lock();
            let commit = self.pending_forge_commits.read(player);
            assert(commit.commit_id != 0, 'No pending forge commit');
            assert(
                get_block_number() >= commit.commit_block + VRF_FALLBACK_BLOCKS,
                'Fallback delay not elapsed',
            );
            let block_hash = get_block_hash_syscall(commit.commit_block + 1).unwrap_syscall();
            assert(block_hash != 0, 'Unavailable block hash');

            let recipes = self.load_pending_forge_recipes(player, commit.recipe_count);
            let msg_hash = self.forge_msg_hash(player, commit, recipes.span());
            let entropy = compute_fallback_entropy(block_hash, msg_hash);
            let outputs = self.settle_forge_commit(player, commit, recipes.span(), entropy);
            self.release_reentrancy_lock();
            outputs
        }

        fn inscribe_slot(ref self: ContractState, slot_id: u8, badge_id: u16) {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            let now = self.effective_timestamp_for(player);
            assert(now >= self.season_start_timestamp.read(), 'Season has not started');
            let mut state = self.player_states.read(player);
            assert(!state.showcase_minted, 'Showcase already minted');
            assert(now < self.post_season_end_timestamp.read(), 'Post-season ended');
            assert(!is_wildcard_id(badge_id), 'Wildcards cannot inscribe');
            let (tier, project, shape) = decode_badge_id(badge_id);
            let cost = if now >= self.season_end_timestamp.read() {
                0
            } else {
                get_inscribe_cost(tier)
            };

            if cost > 0 {
                assert(state.ink_balance >= cost, 'Insufficient INK');
                state.ink_balance -= cost;
                self.player_states.write(player, state);
            }

            self.sub_badge_balance(player, badge_id, 1);
            self
                .emit(
                    TransferSingle {
                        operator: player,
                        from: player,
                        to: Zero::zero(),
                        id: badge_id.into(),
                        value: 1,
                    },
                );

            let grid = self.showcase_grids.read(player);
            let next_grid = set_showcase_slot(grid, slot_id, ShowcaseSlot { tier, project, shape });
            self.showcase_grids.write(player, next_grid);

            self.emit(SlotInscribed { player, slot_id, badge_id, ink_cost: cost });
            self.release_reentrancy_lock();
        }

        fn swap_showcase_slots(ref self: ContractState, slot_a: u8, slot_b: u8) {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            let now = self.effective_timestamp_for(player);
            assert(now >= self.season_end_timestamp.read(), 'Only available in post-season');
            assert(now < self.post_season_end_timestamp.read(), 'Post-season ended');
            assert(!self.player_states.read(player).showcase_minted, 'Showcase already minted');

            let grid = self.showcase_grids.read(player);
            let next_grid = swap_showcase_slots_in_grid(grid, slot_a, slot_b);
            self.showcase_grids.write(player, next_grid);

            self.emit(ShowcaseSlotsSwapped { player, slot_a, slot_b });
            self.release_reentrancy_lock();
        }

        fn mint_showcase(ref self: ContractState) {
            self.acquire_reentrancy_lock();
            let player = get_caller_address();
            let now = self.effective_timestamp_for(player);
            assert(now >= self.season_end_timestamp.read(), 'Mint locked until Day 50');
            let mut state = self.player_states.read(player);
            assert(!state.showcase_minted, 'Showcase already minted');
            let nft_addr = self.showcase_nft.read();
            assert(!nft_addr.is_zero(), 'Showcase NFT not set');

            state.showcase_minted = true;
            self.player_states.write(player, state);

            let player_felt: felt252 = player.into();
            let token_id: u256 = player_felt.into();
            IShowcaseNFTDispatcher { contract_address: nft_addr }.mint_from_game(player, token_id);
            self.emit(ShowcaseMinted { player, token_id });
            self.release_reentrancy_lock();
        }

        fn set_eligibility_merkle_root(ref self: ContractState, new_root: felt252) {
            self.acquire_reentrancy_lock();
            assert(get_caller_address() == self.owner.read(), 'Only owner');
            let old_root = self.eligibility_merkle_root.read();
            self.eligibility_merkle_root.write(new_root);
            self.emit(EligibilityMerkleRootUpdated { lane: 'EVM', old_root, new_root });
            self.release_reentrancy_lock();
        }

        fn set_starknet_eligibility_merkle_root(ref self: ContractState, new_root: felt252) {
            self.acquire_reentrancy_lock();
            assert(get_caller_address() == self.owner.read(), 'Only owner');
            let old_root = self.starknet_eligibility_merkle_root.read();
            self.starknet_eligibility_merkle_root.write(new_root);
            self.emit(EligibilityMerkleRootUpdated { lane: 'STARKNET', old_root, new_root });
            self.release_reentrancy_lock();
        }

        fn set_vrf_public_key(ref self: ContractState, new_pk_x: felt252, new_pk_y: felt252) {
            self.acquire_reentrancy_lock();
            assert(get_caller_address() == self.owner.read(), 'Only owner');
            let _ = assert_valid_vrf_public_key(new_pk_x, new_pk_y);
            let old_pk_x = self.vrf_pk_x.read();
            let old_pk_y = self.vrf_pk_y.read();
            self.vrf_pk_x.write(new_pk_x);
            self.vrf_pk_y.write(new_pk_y);
            self.emit(VrfPublicKeyUpdated { old_pk_x, old_pk_y, new_pk_x, new_pk_y });
            self.release_reentrancy_lock();
        }

        fn set_showcase_nft(ref self: ContractState, nft_address: ContractAddress) {
            self.acquire_reentrancy_lock();
            assert(get_caller_address() == self.owner.read(), 'Only owner');
            assert(!nft_address.is_zero(), 'Invalid showcase NFT');
            assert(self.showcase_nft.read().is_zero(), 'Showcase NFT already set');
            self.showcase_nft.write(nft_address);
            self.emit(ShowcaseNftSet { nft_address });
            self.release_reentrancy_lock();
        }

        fn set_svg_renderer(ref self: ContractState, new_renderer: ContractAddress) {
            self.acquire_reentrancy_lock();
            assert(get_caller_address() == self.owner.read(), 'Only owner');
            assert(!self.svg_renderer_frozen.read(), 'Renderer permanently frozen');
            assert(!new_renderer.is_zero(), 'Invalid renderer address');
            let old_renderer = self.svg_renderer.read();
            self.svg_renderer.write(new_renderer);
            self.emit(SvgRendererUpdated { old_renderer, new_renderer });
            self.release_reentrancy_lock();
        }

        fn freeze_svg_renderer(ref self: ContractState) {
            self.acquire_reentrancy_lock();
            assert(get_caller_address() == self.owner.read(), 'Only owner');
            assert(!self.svg_renderer_frozen.read(), 'Renderer permanently frozen');
            self.svg_renderer_frozen.write(true);
            self.emit(SvgRendererFrozen { renderer: self.svg_renderer.read() });
            self.release_reentrancy_lock();
        }

        fn transfer_ownership(ref self: ContractState, new_owner: ContractAddress) {
            self.acquire_reentrancy_lock();
            let previous_owner = self.owner.read();
            assert(get_caller_address() == previous_owner, 'Only owner');
            assert(!new_owner.is_zero(), 'Invalid owner address');
            self.pending_owner.write(new_owner);
            self.emit(OwnershipTransferStarted { previous_owner, pending_owner: new_owner });
            self.release_reentrancy_lock();
        }

        fn accept_ownership(ref self: ContractState) {
            self.acquire_reentrancy_lock();
            let pending = self.pending_owner.read();
            assert(!pending.is_zero() && get_caller_address() == pending, 'Only pending owner');
            let previous_owner = self.owner.read();
            self.owner.write(pending);
            self.pending_owner.write(Zero::zero());
            self.emit(OwnershipTransferred { previous_owner, new_owner: pending });
            self.release_reentrancy_lock();
        }

        fn testnet_advance_days(ref self: ContractState, days: u8) {
            self.acquire_reentrancy_lock();
            assert(days >= 1 && days <= SEASON_DAYS, 'Invalid day advance');
            let player = get_caller_address();
            let cur = self.player_day_offsets.read(player);
            let next: u16 = cur + days.into();
            assert(next <= 365, 'Day offset limit reached');
            self.player_day_offsets.write(player, next);
            self.emit(TestnetDaysAdvanced { player, days_added: days, total_offset: next });
            self.release_reentrancy_lock();
        }
    }
}
