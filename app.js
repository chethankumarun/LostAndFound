// =========================================================================
// PASTE YOUR DEPLOYED CONTRACT ADDRESS FROM REMIX BELOW
// =========================================================================
const CONTRACT_ADDRESS = "0x8D1f62af58C014AE06c346417b83245B75318fbc";
const GANACHE_RPC = "http://127.0.0.1:7545";

const ABI = [
  "constructor()",
  "event AdminStatusOverride(uint256 indexed itemId, address indexed admin, uint8 newStatus)",
  "event AdminUpdated(address indexed adminAddress, bool status)",
  "event ItemMarkedFound(uint256 indexed itemId, address indexed finder)",
  "event ItemReported(uint256 indexed itemId, address indexed owner, string description)",
  "event ItemReturned(uint256 indexed itemId, address indexed owner)",
  "function adminUpdateStatus(uint256 _itemId, uint8 _newStatus)",
  "function claimItem(uint256 _itemId)",
  "function getItemStatus(uint256 _itemId) view returns (uint256 id, string description, address owner, address finder, string statusText)",
  "function isAdmin(address) view returns (bool)",
  "function markFound(uint256 _itemId)",
  "function reportLostItem(uint256 _itemId, string _description)",
  "function setAdmin(address _admin, bool _status)",
  "function superAdmin() view returns (address)"
];

let provider, readProvider, signer, contract, readContract, currentAccount;
let isAdminUser = false;
let isSuperAdminUser = false;

function showToast(msg, isError = false) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = msg;
  toast.className = `fixed bottom-5 right-5 z-50 max-w-sm text-xs font-medium rounded-xl shadow-xl px-4 py-3 border transition-all ${
    isError ? "bg-rose-950 text-rose-100 border-rose-700" : "bg-slate-900 text-white border-slate-700"
  }`;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 5000);
}

function shortAddr(addr) {
  if (!addr || addr === ethers.ZeroAddress) return "Pending";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

// Parses either plain text or JSON {"text": "...", "image": "..."} stored in _description
function parseItemPayload(rawDescription) {
  try {
    const parsed = JSON.parse(rawDescription);
    if (parsed && typeof parsed === "object" && "text" in parsed) {
      return { text: parsed.text || "", image: parsed.image || "" };
    }
  } catch (e) {}
  return { text: rawDescription, image: "" };
}

// Compresses an uploaded image file to a lightweight JPEG Data URL (~3-4 KB) for on-chain storage
function compressImageToDataURL(file, maxWidth = 120, quality = 0.5) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Auto-calculates the next sequential Item ID (starts at 101)
async function calculateNextItemId() {
  const rProv = readProvider || provider;
  const rCont = readContract || contract;
  if (!rProv || !rCont) return 101;

  const latestBlock = await rProv.getBlockNumber();
  let maxId = 100;

  for (let b = 1; b <= latestBlock; b++) {
    const block = await rProv.getBlock(b);
    if (!block || !block.transactions) continue;

    for (const txHash of block.transactions) {
      const tx = await rProv.getTransaction(txHash);
      if (tx && tx.to && tx.to.toLowerCase() === CONTRACT_ADDRESS.toLowerCase()) {
        const receipt = await rProv.getTransactionReceipt(txHash);
        if (!receipt || receipt.status === 0) continue;

        try {
          const parsed = rCont.interface.parseTransaction({ data: tx.data });
          if (parsed && parsed.name === "reportLostItem") {
            const idNum = Number(parsed.args[0]);
            if (!Number.isNaN(idNum) && idNum > maxId) {
              maxId = idNum;
            }
          }
        } catch (e) {}
      }
    }
  }

  return maxId + 1;
}

window.addEventListener("DOMContentLoaded", async () => {
  try {
    readProvider = new ethers.JsonRpcProvider(GANACHE_RPC);
    readContract = new ethers.Contract(CONTRACT_ADDRESS, ABI, readProvider);
    if (typeof onBlockchainReady === "function") {
      await onBlockchainReady();
    }
  } catch (e) {
    console.warn("Direct Ganache RPC not reachable yet:", e);
  }

  if (window.ethereum) {
    const accounts = await window.ethereum.request({ method: "eth_accounts" });
    if (accounts.length > 0) {
      await initWeb3(false);
    }
    window.ethereum.on("accountsChanged", () => window.location.reload());
    window.ethereum.on("chainChanged", () => window.location.reload());
  }
});

async function connectWallet() {
  await initWeb3(true);
}

async function initWeb3(requestPrompt = true) {
  if (!window.ethereum) {
    return showToast("MetaMask not detected. Please install or unlock MetaMask.", true);
  }
  try {
    provider = new ethers.BrowserProvider(window.ethereum);
    if (requestPrompt) {
      await provider.send("eth_requestAccounts", []);
    }
    signer = await provider.getSigner();
    currentAccount = await signer.getAddress();

    const walletBtnText = document.getElementById("walletBtnText");
    if (walletBtnText) walletBtnText.textContent = shortAddr(currentAccount);
    renderDisconnectButton();

    contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, signer);
    const reader = readContract || contract;

    isAdminUser = await reader.isAdmin(currentAccount);
    const superAdminAddr = await reader.superAdmin();
    isSuperAdminUser = currentAccount.toLowerCase() === superAdminAddr.toLowerCase();

    updateNavBadge();

    if (typeof onWalletConnected === "function") {
      await onWalletConnected();
    }

    if (requestPrompt) showToast("Wallet connected to ReclaimChain.");
  } catch (err) {
    console.error("Web3 Init Error:", err);
    showToast(err.reason || err.message || "Web3 connection error.", true);
  }
}

function renderDisconnectButton() {
  const badge = document.getElementById("roleBadge");
  if (!badge || document.getElementById("disconnectBtn")) return;

  const btn = document.createElement("button");
  btn.id = "disconnectBtn";
  btn.onclick = disconnectWallet;
  btn.textContent = "Disconnect";
  btn.className = "text-xs font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-3 py-2 rounded-lg transition";
  badge.parentElement.appendChild(btn);
}

async function disconnectWallet() {
  if (window.ethereum && window.ethereum.request) {
    try {
      await window.ethereum.request({
        method: "wallet_revokePermissions",
        params: [{ eth_accounts: {} }]
      });
    } catch (e) {}
  }
  currentAccount = null;
  contract = null;
  signer = null;
  window.location.reload();
}

function updateNavBadge() {
  const badge = document.getElementById("roleBadge");
  if (!badge) return;
  badge.classList.remove("hidden");

  if (isSuperAdminUser) {
    badge.className = "hidden sm:flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-purple-100 text-purple-900 border border-purple-300";
    badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-purple-600"></span><span>Super Admin</span>`;
  } else if (isAdminUser) {
    badge.className = "hidden sm:flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300";
    badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-500"></span><span>Authorized Admin</span>`;
  } else {
    badge.className = "hidden sm:flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200";
    badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-indigo-500"></span><span>Citizen / User</span>`;
  }
}