// Canonical OpenZeppelin Cairo v4.0.1 SRC-5 interface IDs and safe receiver checks.

use core::num::traits::Zero;
use starknet::syscalls::get_class_hash_at_syscall;
use starknet::{ContractAddress, SyscallResultTrait};

pub const ISRC5_ID: felt252 =
    0x3f918d17e5ee77373b56385708f855659a07f75997f365cf87748628532a055;
pub const ISRC6_ID: felt252 =
    0x2ceccef7f994940b3962a6c67e0ba4fcd37df7d131417c604f91e03caecc1cd;
pub const IERC1155_ID: felt252 =
    0x6114a8f75559e1b39fcba08ce02961a1aa082d9256a158dd3e64964e4b1b52;
pub const IERC1155_METADATA_URI_ID: felt252 =
    0xcabe2400d5fe509e1735ba9bad205ba5f3ca6e062da406f72f113feb889ef7;
pub const IERC1155_RECEIVER_ID: felt252 =
    0x15e8665b5af20040c3af1670509df02eb916375cdf7d8cbaf7bd553a257515e;
pub const IERC721_ID: felt252 =
    0x33eb2f84c309543403fd69f0d0f363781ef06ef6faeb0131ff16ea3175bd943;
pub const IERC721_METADATA_ID: felt252 =
    0xabbcd595a567dce909050a1038e055daccb3c42af06f0add544fa90ee91f25;
pub const IERC721_RECEIVER_ID: felt252 =
    0x3a0dff5f70d80458ad14ae37bb182a728e3c8cdda0402a5daa86620bdf910bc;

#[starknet::interface]
pub trait ISRC5<TContractState> {
    fn supports_interface(self: @TContractState, interface_id: felt252) -> bool;
}

#[starknet::interface]
pub trait IERC1155Receiver<TContractState> {
    fn on_erc1155_received(
        ref self: TContractState,
        operator: ContractAddress,
        from: ContractAddress,
        token_id: u256,
        value: u256,
        data: Span<felt252>,
    ) -> felt252;
    fn on_erc1155_batch_received(
        ref self: TContractState,
        operator: ContractAddress,
        from: ContractAddress,
        token_ids: Span<u256>,
        values: Span<u256>,
        data: Span<felt252>,
    ) -> felt252;
}

#[starknet::interface]
pub trait IERC721Receiver<TContractState> {
    fn on_erc721_received(
        ref self: TContractState,
        operator: ContractAddress,
        from: ContractAddress,
        token_id: u256,
        data: Span<felt252>,
    ) -> felt252;
}

/// Checks if `to` accepts a single ERC-1155 transfer:
/// - Undeployed / counterfactual account address (class_hash == 0): allowed without callback.
/// - Deployed contract implementing `IERC1155_RECEIVER_ID`: must return `IERC1155_RECEIVER_ID`.
/// - Deployed contract without receiver: must support `ISRC6_ID` (Starknet smart account).
pub fn check_on_erc1155_received(
    operator: ContractAddress,
    from: ContractAddress,
    to: ContractAddress,
    token_id: u256,
    value: u256,
    data: Span<felt252>,
) -> bool {
    let class_hash = get_class_hash_at_syscall(to).unwrap_syscall();
    if class_hash.is_zero() {
        return true;
    }
    let src5 = ISRC5Dispatcher { contract_address: to };
    if src5.supports_interface(IERC1155_RECEIVER_ID) {
        let mut recv = IERC1155ReceiverDispatcher { contract_address: to };
        recv.on_erc1155_received(operator, from, token_id, value, data) == IERC1155_RECEIVER_ID
    } else {
        src5.supports_interface(ISRC6_ID)
    }
}

pub fn check_on_erc1155_batch_received(
    operator: ContractAddress,
    from: ContractAddress,
    to: ContractAddress,
    token_ids: Span<u256>,
    values: Span<u256>,
    data: Span<felt252>,
) -> bool {
    let class_hash = get_class_hash_at_syscall(to).unwrap_syscall();
    if class_hash.is_zero() {
        return true;
    }
    let src5 = ISRC5Dispatcher { contract_address: to };
    if src5.supports_interface(IERC1155_RECEIVER_ID) {
        let mut recv = IERC1155ReceiverDispatcher { contract_address: to };
        recv
            .on_erc1155_batch_received(
                operator, from, token_ids, values, data,
            ) == IERC1155_RECEIVER_ID
    } else {
        src5.supports_interface(ISRC6_ID)
    }
}

pub fn check_on_erc721_received(
    operator: ContractAddress,
    from: ContractAddress,
    to: ContractAddress,
    token_id: u256,
    data: Span<felt252>,
) -> bool {
    let class_hash = get_class_hash_at_syscall(to).unwrap_syscall();
    if class_hash.is_zero() {
        return true;
    }
    let src5 = ISRC5Dispatcher { contract_address: to };
    if src5.supports_interface(IERC721_RECEIVER_ID) {
        let mut recv = IERC721ReceiverDispatcher { contract_address: to };
        recv.on_erc721_received(operator, from, token_id, data) == IERC721_RECEIVER_ID
    } else {
        src5.supports_interface(ISRC6_ID)
    }
}
