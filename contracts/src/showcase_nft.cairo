use starknet::ContractAddress;

#[starknet::interface]
pub trait IShowcaseNFT<TContractState> {
    // SRC-5
    fn supports_interface(self: @TContractState, interface_id: felt252) -> bool;

    // ERC-721 Metadata
    fn name(self: @TContractState) -> ByteArray;
    fn symbol(self: @TContractState) -> ByteArray;
    fn token_uri(self: @TContractState, token_id: u256) -> ByteArray;
    fn tokenURI(self: @TContractState, tokenId: u256) -> ByteArray;

    // ERC-721 Core
    fn balance_of(self: @TContractState, account: ContractAddress) -> u256;
    fn owner_of(self: @TContractState, token_id: u256) -> ContractAddress;
    fn safe_transfer_from(
        ref self: TContractState,
        from: ContractAddress,
        to: ContractAddress,
        token_id: u256,
        data: Span<felt252>,
    );
    fn transfer_from(
        ref self: TContractState, from: ContractAddress, to: ContractAddress, token_id: u256,
    );
    fn approve(ref self: TContractState, to: ContractAddress, token_id: u256);
    fn set_approval_for_all(ref self: TContractState, operator: ContractAddress, approved: bool);
    fn get_approved(self: @TContractState, token_id: u256) -> ContractAddress;
    fn is_approved_for_all(
        self: @TContractState, owner: ContractAddress, operator: ContractAddress,
    ) -> bool;

    // ERC-721 CamelCase Aliases
    fn balanceOf(self: @TContractState, account: ContractAddress) -> u256;
    fn ownerOf(self: @TContractState, tokenId: u256) -> ContractAddress;
    fn safeTransferFrom(
        ref self: TContractState,
        from: ContractAddress,
        to: ContractAddress,
        tokenId: u256,
        data: Span<felt252>,
    );
    fn transferFrom(
        ref self: TContractState, from: ContractAddress, to: ContractAddress, tokenId: u256,
    );
    fn setApprovalForAll(ref self: TContractState, operator: ContractAddress, approved: bool);
    fn getApproved(self: @TContractState, tokenId: u256) -> ContractAddress;
    fn isApprovedForAll(
        self: @TContractState, owner: ContractAddress, operator: ContractAddress,
    ) -> bool;

    // Game Bridge & Views
    fn mint_from_game(ref self: TContractState, to: ContractAddress, token_id: u256);
    fn total_supply(self: @TContractState) -> u256;
    fn get_game_contract(self: @TContractState) -> ContractAddress;
}

#[starknet::contract]
pub mod ShowcaseNFT {
    use core::num::traits::Zero;
    use starknet::storage::{
        Map, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_caller_address};
    use crate::loot_showcase::{ILootShowcaseDispatcher, ILootShowcaseDispatcherTrait};
    use crate::standards::{
        IERC721_ID, IERC721_METADATA_ID, ISRC5_ID, check_on_erc721_received,
    };
    use crate::svg_renderer::{
        IShowcaseSvgRendererDispatcher, IShowcaseSvgRendererDispatcherTrait,
    };

    #[storage]
    struct Storage {
        game_contract: ContractAddress,
        reentrancy_locked: bool,
        owners: Map<u256, ContractAddress>,
        balances: Map<ContractAddress, u256>,
        token_approvals: Map<u256, ContractAddress>,
        operator_approvals: Map<(ContractAddress, ContractAddress), bool>,
        total_supply: u256,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        Transfer: Transfer,
        Approval: Approval,
        ApprovalForAll: ApprovalForAll,
    }

    #[derive(Drop, starknet::Event)]
    pub struct Transfer {
        #[key]
        pub from: ContractAddress,
        #[key]
        pub to: ContractAddress,
        #[key]
        pub token_id: u256,
    }

    #[derive(Drop, starknet::Event)]
    pub struct Approval {
        #[key]
        pub owner: ContractAddress,
        #[key]
        pub approved: ContractAddress,
        #[key]
        pub token_id: u256,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ApprovalForAll {
        #[key]
        pub owner: ContractAddress,
        #[key]
        pub operator: ContractAddress,
        pub approved: bool,
    }

    #[constructor]
    fn constructor(ref self: ContractState, game_contract: ContractAddress) {
        assert(!game_contract.is_zero(), 'Invalid game contract');
        self.game_contract.write(game_contract);
        self.reentrancy_locked.write(false);
        self.total_supply.write(0);
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn acquire_lock(ref self: ContractState) {
            assert(!self.reentrancy_locked.read(), 'ReentrancyGuard: reentrant call');
            self.reentrancy_locked.write(true);
        }

        fn release_lock(ref self: ContractState) {
            self.reentrancy_locked.write(false);
        }

        fn require_owner_of(self: @ContractState, token_id: u256) -> ContractAddress {
            let owner = self.owners.read(token_id);
            assert(!owner.is_zero(), 'ERC721: invalid token ID');
            owner
        }

        fn is_authorized(
            self: @ContractState, owner: ContractAddress, spender: ContractAddress, token_id: u256,
        ) -> bool {
            spender == owner
                || self.token_approvals.read(token_id) == spender
                || self.operator_approvals.read((owner, spender))
        }

        fn transfer_internal(
            ref self: ContractState, from: ContractAddress, to: ContractAddress, token_id: u256,
        ) {
            assert(!to.is_zero(), 'ERC721: invalid receiver');
            let owner = self.require_owner_of(token_id);
            assert(from == owner, 'ERC721: invalid sender');
            let caller = get_caller_address();
            assert(self.is_authorized(owner, caller, token_id), 'ERC721: unauthorized caller');

            // Clear single-token approval & update balances/owner (CEI)
            self.token_approvals.write(token_id, Zero::zero());
            self.balances.write(from, self.balances.read(from) - 1);
            self.balances.write(to, self.balances.read(to) + 1);
            self.owners.write(token_id, to);
            self.emit(Transfer { from, to, token_id });
        }

        fn safe_transfer_internal(
            ref self: ContractState,
            from: ContractAddress,
            to: ContractAddress,
            token_id: u256,
            data: Span<felt252>,
        ) {
            self.transfer_internal(from, to, token_id);
            let caller = get_caller_address();
            assert(
                check_on_erc721_received(caller, from, to, token_id, data),
                'ERC721: invalid receiver',
            );
        }

        fn render_token_uri(self: @ContractState, token_id: u256) -> ByteArray {
            let _ = self.require_owner_of(token_id);
            let creator_felt: felt252 = token_id.try_into().expect('ERC721: invalid token ID');
            let creator: ContractAddress = creator_felt
                .try_into()
                .expect('ERC721: invalid token ID');
            let game = ILootShowcaseDispatcher { contract_address: self.game_contract.read() };
            let (grid, daily_yield, shiny, renderer_addr) = game.get_showcase_render_data(creator);
            let renderer = IShowcaseSvgRendererDispatcher { contract_address: renderer_addr };
            renderer.render_showcase_token_uri(token_id, grid, daily_yield, shiny)
        }
    }

    #[abi(embed_v0)]
    impl ShowcaseNFTImpl of super::IShowcaseNFT<ContractState> {
        fn supports_interface(self: @ContractState, interface_id: felt252) -> bool {
            interface_id == ISRC5_ID
                || interface_id == IERC721_ID
                || interface_id == IERC721_METADATA_ID
        }

        fn name(self: @ContractState) -> ByteArray {
            "Loot Showcase"
        }

        fn symbol(self: @ContractState) -> ByteArray {
            "LOOTSC"
        }

        fn token_uri(self: @ContractState, token_id: u256) -> ByteArray {
            self.render_token_uri(token_id)
        }

        fn tokenURI(self: @ContractState, tokenId: u256) -> ByteArray {
            self.render_token_uri(tokenId)
        }

        fn balance_of(self: @ContractState, account: ContractAddress) -> u256 {
            assert(!account.is_zero(), 'ERC721: invalid account');
            self.balances.read(account)
        }

        fn owner_of(self: @ContractState, token_id: u256) -> ContractAddress {
            self.require_owner_of(token_id)
        }

        fn safe_transfer_from(
            ref self: ContractState,
            from: ContractAddress,
            to: ContractAddress,
            token_id: u256,
            data: Span<felt252>,
        ) {
            self.acquire_lock();
            self.safe_transfer_internal(from, to, token_id, data);
            self.release_lock();
        }

        fn transfer_from(
            ref self: ContractState, from: ContractAddress, to: ContractAddress, token_id: u256,
        ) {
            self.acquire_lock();
            self.transfer_internal(from, to, token_id);
            self.release_lock();
        }

        fn approve(ref self: ContractState, to: ContractAddress, token_id: u256) {
            self.acquire_lock();
            let owner = self.require_owner_of(token_id);
            let caller = get_caller_address();
            assert(
                caller == owner || self.operator_approvals.read((owner, caller)),
                'ERC721: unauthorized caller',
            );
            assert(to != owner, 'ERC721: invalid operator');
            self.token_approvals.write(token_id, to);
            self.emit(Approval { owner, approved: to, token_id });
            self.release_lock();
        }

        fn set_approval_for_all(
            ref self: ContractState, operator: ContractAddress, approved: bool,
        ) {
            self.acquire_lock();
            let caller = get_caller_address();
            assert(caller != operator, 'ERC721: invalid operator');
            self.operator_approvals.write((caller, operator), approved);
            self.emit(ApprovalForAll { owner: caller, operator, approved });
            self.release_lock();
        }

        fn get_approved(self: @ContractState, token_id: u256) -> ContractAddress {
            let _ = self.require_owner_of(token_id);
            self.token_approvals.read(token_id)
        }

        fn is_approved_for_all(
            self: @ContractState, owner: ContractAddress, operator: ContractAddress,
        ) -> bool {
            self.operator_approvals.read((owner, operator))
        }

        fn balanceOf(self: @ContractState, account: ContractAddress) -> u256 {
            self.balance_of(account)
        }

        fn ownerOf(self: @ContractState, tokenId: u256) -> ContractAddress {
            self.owner_of(tokenId)
        }

        fn safeTransferFrom(
            ref self: ContractState,
            from: ContractAddress,
            to: ContractAddress,
            tokenId: u256,
            data: Span<felt252>,
        ) {
            self.safe_transfer_from(from, to, tokenId, data);
        }

        fn transferFrom(
            ref self: ContractState, from: ContractAddress, to: ContractAddress, tokenId: u256,
        ) {
            self.transfer_from(from, to, tokenId);
        }

        fn setApprovalForAll(ref self: ContractState, operator: ContractAddress, approved: bool) {
            self.set_approval_for_all(operator, approved);
        }

        fn getApproved(self: @ContractState, tokenId: u256) -> ContractAddress {
            self.get_approved(tokenId)
        }

        fn isApprovedForAll(
            self: @ContractState, owner: ContractAddress, operator: ContractAddress,
        ) -> bool {
            self.is_approved_for_all(owner, operator)
        }

        fn mint_from_game(ref self: ContractState, to: ContractAddress, token_id: u256) {
            self.acquire_lock();
            assert(get_caller_address() == self.game_contract.read(), 'Only game contract');
            assert(!to.is_zero(), 'ERC721: invalid receiver');
            assert(self.owners.read(token_id).is_zero(), 'ERC721: token already minted');

            self.owners.write(token_id, to);
            self.balances.write(to, self.balances.read(to) + 1);
            self.total_supply.write(self.total_supply.read() + 1);
            self.emit(Transfer { from: Zero::zero(), to, token_id });
            self.release_lock();
        }

        fn total_supply(self: @ContractState) -> u256 {
            self.total_supply.read()
        }

        fn get_game_contract(self: @ContractState) -> ContractAddress {
            self.game_contract.read()
        }
    }
}
