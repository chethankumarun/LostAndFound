// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract LostAndFound {
    enum ItemStatus { Lost, Found, Returned }

    struct Item {
        uint256 id;
        string description;
        address owner;
        address finder;
        ItemStatus status;
        uint256 timestamp;
    }

    address public superAdmin;
    mapping(address => bool) public isAdmin;
    mapping(uint256 => Item) private items;
    mapping(uint256 => bool) private itemExists;

    event ItemReported(uint256 indexed itemId, address indexed owner, string description);
    event ItemMarkedFound(uint256 indexed itemId, address indexed finder);
    event ItemReturned(uint256 indexed itemId, address indexed owner);
    event AdminUpdated(address indexed adminAddress, bool status);
    event AdminStatusOverride(uint256 indexed itemId, address indexed admin, ItemStatus newStatus);

    modifier onlySuperAdmin() {
        require(msg.sender == superAdmin, "Auth: Only Super Admin allowed");
        _;
    }

    modifier onlyAdmin() {
        require(isAdmin[msg.sender], "Auth: Only authorized admins allowed");
        _;
    }

    modifier onlyItemOwner(uint256 _itemId) {
        require(itemExists[_itemId], "Item does not exist");
        require(items[_itemId].owner == msg.sender, "Auth: You are not the item owner");
        _;
    }

    constructor() {
        superAdmin = msg.sender;
        isAdmin[msg.sender] = true;
    }

    function setAdmin(address _admin, bool _status) external onlySuperAdmin {
        isAdmin[_admin] = _status;
        emit AdminUpdated(_admin, _status);
    }

    function reportLostItem(uint256 _itemId, string calldata _description) external {
        require(!itemExists[_itemId], "Item ID already registered");
        require(bytes(_description).length > 0, "Description required");

        items[_itemId] = Item({
            id: _itemId,
            description: _description,
            owner: msg.sender,
            finder: address(0),
            status: ItemStatus.Lost,
            timestamp: block.timestamp
        });
        itemExists[_itemId] = true;

        emit ItemReported(_itemId, msg.sender, _description);
    }

    // Anyone (except the owner) can mark a Lost item as Found
    function markFound(uint256 _itemId) external {
        require(itemExists[_itemId], "Item does not exist");
        require(items[_itemId].status == ItemStatus.Lost, "Item is not in Lost state");
        require(items[_itemId].owner != msg.sender, "Owner cannot mark own item as found");

        items[_itemId].status = ItemStatus.Found;
        items[_itemId].finder = msg.sender;

        emit ItemMarkedFound(_itemId, msg.sender);
    }

    // Owner (or an Admin) can mark a Found item as Returned/Received
    function claimItem(uint256 _itemId) external {
        require(itemExists[_itemId], "Item does not exist");
        require(
            items[_itemId].owner == msg.sender || isAdmin[msg.sender],
            "Auth: Only owner or admin can mark returned"
        );
        require(items[_itemId].status == ItemStatus.Found, "Item has not been found yet");

        items[_itemId].status = ItemStatus.Returned;

        emit ItemReturned(_itemId, items[_itemId].owner);
    }

    // Admin can set any item to any state: 0 = Lost, 1 = Found, 2 = Returned (Received)
    function adminUpdateStatus(uint256 _itemId, uint8 _newStatus) external onlyAdmin {
        require(itemExists[_itemId], "Item does not exist");
        require(_newStatus <= uint8(ItemStatus.Returned), "Invalid status code");

        ItemStatus targetStatus = ItemStatus(_newStatus);
        items[_itemId].status = targetStatus;

        if (targetStatus == ItemStatus.Lost) {
            items[_itemId].finder = address(0);
        } else if (targetStatus == ItemStatus.Found && items[_itemId].finder == address(0)) {
            items[_itemId].finder = msg.sender;
        }

        emit AdminStatusOverride(_itemId, msg.sender, targetStatus);
    }

    function getItemStatus(uint256 _itemId) external view returns (
        uint256 id,
        string memory description,
        address owner,
        address finder,
        string memory statusText
    ) {
        require(itemExists[_itemId], "Item does not exist");
        Item memory item = items[_itemId];

        string memory statusStr = "Lost";
        if (item.status == ItemStatus.Found) statusStr = "Found";
        else if (item.status == ItemStatus.Returned) statusStr = "Returned";

        return (item.id, item.description, item.owner, item.finder, statusStr);
    }
}