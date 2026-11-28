// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title HSKAITradingVault
/// @notice AI-driven autonomous trading vault on HashKey Chain (Chain ID 133).
///         An off-chain AI signal agent submits price signals; the contract
///         executes Stop-Loss / Take-Profit order fulfillment on-chain.
/// @dev    Deployed on HashKey Chain Testnet (RPC: https://testnet.hsk.xyz, ChainID: 133).
///         Security: CEI pattern, nonReentrant mutex, min/max bounds, address(0) guards.
contract HSKAITradingVault {

    // ─── Structs ──────────────────────────────────────────────────────────────

    struct Order {
        address trader;
        address token;          // ERC-20 token being tracked (address(0) = native HSK)
        uint256 amount;         // Position size (in token decimals or wei for native)
        uint256 stopLossE8;     // Stop-loss price × 1e8 (e.g. $2400.00 = 240000000000)
        uint256 takeProfitE8;   // Take-profit price × 1e8
        bool    active;
        uint64  createdAt;
    }

    struct AISignal {
        address pair;           // Trading pair identifier (token address)
        uint256 priceE8;        // Reported price × 1e8
        uint64  timestamp;
        bytes32 signalHash;     // keccak256(abi.encodePacked(pair, priceE8, timestamp, nonce))
    }

    // ─── Events ───────────────────────────────────────────────────────────────

    event OrderCreated(uint256 indexed orderId, address indexed trader, address token, uint256 stopLossE8, uint256 takeProfitE8);
    event OrderCancelled(uint256 indexed orderId, address indexed trader);
    event OrderTriggered(uint256 indexed orderId, uint256 execPriceE8, string triggerType);
    event SignalSubmitted(address indexed pair, uint256 priceE8, uint64 timestamp);
    event AgentUpdated(address indexed oldAgent, address indexed newAgent);

    // ─── State ────────────────────────────────────────────────────────────────

    address public owner;
    address public aiAgent;             // Off-chain AI signal submitter (EOA or multisig)
    uint256 public nextOrderId = 1;     // Start from 1; 0 = uninitialized sentinel
    uint256 private locked = 1;         // Reentrancy guard

    uint256 public constant MAX_ORDERS_PER_TRADER = 50;
    uint256 public constant MIN_SIGNAL_INTERVAL   = 5;   // seconds between signals per pair

    mapping(uint256 => Order)   public orders;
    mapping(address => uint256) public latestPriceE8;        // pair => latest price
    mapping(address => uint64)  public lastSignalAt;          // pair => last signal timestamp
    mapping(address => uint256) public traderOrderCount;      // trader => active order count

    // ─── Modifiers ────────────────────────────────────────────────────────────

    modifier nonReentrant() {
        require(locked == 1, "reentrancy");
        locked = 2;
        _;
        locked = 1;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "only owner");
        _;
    }

    modifier onlyAgent() {
        require(msg.sender == aiAgent || msg.sender == owner, "only AI agent");
        _;
    }

    // ─── Constructor ──────────────────────────────────────────────────────────

    constructor(address _aiAgent) {
        require(_aiAgent != address(0), "zero agent");
        owner   = msg.sender;
        aiAgent = _aiAgent;
    }

    // ─── Admin ────────────────────────────────────────────────────────────────

    /// @notice Rotate AI agent address (e.g. hot-key rotation without redeploy)
    function setAIAgent(address _newAgent) external onlyOwner {
        require(_newAgent != address(0), "zero agent");
        emit AgentUpdated(aiAgent, _newAgent);
        aiAgent = _newAgent;
    }

    // ─── Trader Actions ───────────────────────────────────────────────────────

    /// @notice Register a new guarded order. Caller is the trader.
    /// @param token  ERC-20 token to guard (use address(0) for native HSK)
    /// @param amount Position size (informational; actual settlement is off-chain)
    function createOrder(
        address token,
        uint256 amount,
        uint256 stopLossE8,
        uint256 takeProfitE8
    ) external returns (uint256 orderId) {
        require(amount > 0, "zero amount");
        require(stopLossE8 > 0 && stopLossE8 < takeProfitE8, "invalid bounds");
        require(traderOrderCount[msg.sender] < MAX_ORDERS_PER_TRADER, "order cap");

        orderId = nextOrderId++;
        orders[orderId] = Order({
            trader:       msg.sender,
            token:        token,
            amount:       amount,
            stopLossE8:   stopLossE8,
            takeProfitE8: takeProfitE8,
            active:       true,
            createdAt:    uint64(block.timestamp)
        });
        traderOrderCount[msg.sender]++;

        emit OrderCreated(orderId, msg.sender, token, stopLossE8, takeProfitE8);
    }

    /// @notice Cancel an active order (trader only)
    function cancelOrder(uint256 orderId) external {
        Order storage o = orders[orderId];
        require(msg.sender == o.trader, "only trader");
        require(o.active, "inactive");
        o.active = false;
        traderOrderCount[msg.sender] = traderOrderCount[msg.sender] > 0
            ? traderOrderCount[msg.sender] - 1
            : 0;
        emit OrderCancelled(orderId, msg.sender);
    }

    // ─── AI Agent Actions ─────────────────────────────────────────────────────

    /// @notice AI agent submits a price signal for a trading pair.
    ///         Signals are rate-limited to prevent spam / gas DoS.
    function submitSignal(address pair, uint256 priceE8) external onlyAgent {
        require(pair != address(0), "zero pair");
        require(priceE8 > 0, "zero price");
        require(block.timestamp >= lastSignalAt[pair] + MIN_SIGNAL_INTERVAL, "too fast");

        latestPriceE8[pair]  = priceE8;
        lastSignalAt[pair]   = uint64(block.timestamp);

        emit SignalSubmitted(pair, priceE8, uint64(block.timestamp));
    }

    /// @notice AI agent triggers execution on a specific order using the latest price.
    ///         Only executes if Stop-Loss or Take-Profit threshold is crossed.
    function triggerOrder(uint256 orderId) external nonReentrant onlyAgent {
        Order storage o = orders[orderId];
        require(o.active, "inactive order");

        uint256 price = latestPriceE8[o.token];
        require(price > 0, "no price signal");
        require(
            price <= o.stopLossE8 || price >= o.takeProfitE8,
            "threshold not met"
        );

        // CEI: update state before any external effects
        o.active = false;
        traderOrderCount[o.trader] = traderOrderCount[o.trader] > 0
            ? traderOrderCount[o.trader] - 1
            : 0;

        string memory kind = price <= o.stopLossE8 ? "STOP_LOSS" : "TAKE_PROFIT";
        emit OrderTriggered(orderId, price, kind);
    }

    /// @notice Batch-trigger up to `limit` orders for a given pair at the latest price.
    ///         Gas-bounded by limit to prevent DoS.
    function batchTrigger(uint256[] calldata orderIds) external nonReentrant onlyAgent {
        require(orderIds.length <= 20, "batch too large");
        for (uint256 i = 0; i < orderIds.length; i++) {
            uint256 oid = orderIds[i];
            Order storage o = orders[oid];
            if (!o.active) continue;
            uint256 price = latestPriceE8[o.token];
            if (price == 0) continue;
            if (price > o.stopLossE8 && price < o.takeProfitE8) continue;

            o.active = false;
            traderOrderCount[o.trader] = traderOrderCount[o.trader] > 0
                ? traderOrderCount[o.trader] - 1
                : 0;
            string memory kind = price <= o.stopLossE8 ? "STOP_LOSS" : "TAKE_PROFIT";
            emit OrderTriggered(oid, price, kind);
        }
    }

    // ─── View ─────────────────────────────────────────────────────────────────

    /// @notice Check if an order would trigger at the latest known price
    function wouldTrigger(uint256 orderId) external view returns (bool, string memory) {
        Order storage o = orders[orderId];
        if (!o.active) return (false, "inactive");
        uint256 price = latestPriceE8[o.token];
        if (price == 0) return (false, "no_price");
        if (price <= o.stopLossE8) return (true, "STOP_LOSS");
        if (price >= o.takeProfitE8) return (true, "TAKE_PROFIT");
        return (false, "holding");
    }
}
