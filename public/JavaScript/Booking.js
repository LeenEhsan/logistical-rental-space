const socket = io();
let currentRoom = null;
let selectedAd = null;
let chatReady = false;

window.addEventListener("load", () => {
  loadSelectedAd();
  setActionButtonsState();

  const input = document.getElementById("chatMessageInput");
  if (input) {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        sendMessage();
      }
    });
  }
});

function goBackToAdvertising() {
  window.location.href = "/HTML/advertising.html";
}

function joinNegotiationRoom(roomCode) {
  if (!roomCode) return;
  currentRoom = roomCode;
  chatReady = true;
  socket.emit("join_room", roomCode);
}

function loadSelectedAd() {
  const adId = localStorage.getItem("selected_ad_id");
  if (!adId) {
    alert("No selected ad found.");
    return;
  }

  fetch(`/getAd/${adId}`)
    .then((res) => res.json())
    .then((data) => {
      if (!data.success || !data.ad) {
        alert("Ad not found.");
        return;
      }

      selectedAd = data.ad;

      document.getElementById("displayAdName").textContent =
        selectedAd.truck_type || "Confirm Booking";

      document.getElementById("bookingRoute").textContent =
        `${selectedAd.pickup_location || "---"} → ${selectedAd.dropoff_location || "---"}`;

      document.getElementById("bookingTruckId").textContent =
        selectedAd.truck_id || "---";

      document.getElementById("bookingBasePrice").textContent =
        `SAR ${Number(selectedAd.price) || 0}`;

      const maxW = Number(selectedAd.max_weight) || 0;
      const maxV = Number(selectedAd.max_volume) || 0;
      const usedW = Number(selectedAd.current_used_weight) || 0;
      const usedV = Number(selectedAd.current_used_volume) || 0;

      let unusedCapacity = maxV <= maxW ? maxV - usedV : maxW - usedW;
      let unit = maxV <= maxW ? "m³" : "kg";
      unusedCapacity = Math.max(0, unusedCapacity);

      localStorage.setItem("capacityUnit", unit);
      document.getElementById("rentedCapacityTitle").textContent =
        `Required Capacity (${unit})`;

      document.getElementById("availableCapacity").textContent =
        `${unusedCapacity} ${unit}`;

      const input = document.getElementById("rentedCapacity");
      input.max = unusedCapacity;
      input.placeholder = `Max: ${unusedCapacity} ${unit}`;
    })
    .catch((err) => {
      console.error("Fetch booking error:", err);
      alert("Server connection error");
    });
}

function updatePrice() {
  if (!selectedAd) return;

  const input = document.getElementById("rentedCapacity");
  const errorBox = document.getElementById("rentedCapacityError");
  const rentedVal = Number(input.value);
  const unit = localStorage.getItem("capacityUnit");

  errorBox.textContent = "";

  const maxAllowed = Number(input.max);

  if (!rentedVal || rentedVal <= 0) {
    errorBox.textContent = "Please enter a valid capacity.";
    return;
  }

  if (rentedVal > maxAllowed) {
    errorBox.textContent = `Requested capacity exceeds available space (${maxAllowed} ${unit}).`;
    input.value = maxAllowed;
    return;
  }

  const baseFlatPrice = Number(selectedAd.price) || 0;
  let total = 0;

  if (maxAllowed > 0) {
    total = Math.round((rentedVal / maxAllowed) * baseFlatPrice * 100) / 100;
  }

  document.getElementById("finalPrice").textContent = `SAR ${total}`;

  localStorage.setItem("calculated_price", total);
  localStorage.setItem("booked_capacity", rentedVal);
  setActionButtonsState();
}

function openChat() {
  const customerId = localStorage.getItem("user_id");
  const truckAdId = localStorage.getItem("selected_ad_id");

  if (!customerId || !truckAdId) {
    showActionError("Missing user or ad information.");
    return;
  }

  const chatOverlay = document.getElementById("chatOverlay");
  const chatBody = document.getElementById("chatBody");
  const input = document.getElementById("chatMessageInput");

  if (chatOverlay) chatOverlay.classList.add("show");

  if (chatBody && !chatBody.dataset.initialized) {
    chatBody.innerHTML = `<div class="chat-day-label">Today</div>`;
    chatBody.dataset.initialized = "true";
  }

  showChatHint();

  if (input) input.focus();

  if (chatReady && currentRoom) {
    loadChatHistory(currentRoom);
    return;
  }

  fetch("/api/chat/create-inquiry-room", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer_id: Number(customerId),
      truck_ad_id: Number(truckAdId),
    }),
  })
    .then((res) => res.json())
    .then((result) => {
      if (!result.success || !result.room_code) {
        showActionError(result.message || "Failed to open chat.");
        return;
      }

      currentRoom = result.room_code;
      chatReady = true;

      localStorage.setItem("booking_room_code", result.room_code);
      joinNegotiationRoom(result.room_code);
      loadChatHistory(result.room_code);
    })
    .catch((err) => {
      console.error("Create inquiry room error:", err);
      showActionError("Server connection error while opening chat.");
    });
}

function setActionButtonsState() {
  const confirmBtn = document.querySelector(".confirm-btn-modern");
  const negotiationBtn = document.querySelector(".negotiation-btn-modern");

  if (!confirmBtn || !negotiationBtn) return;

  if (isPriceCalculated()) {
    confirmBtn.classList.remove("disabled");
  } else {
    confirmBtn.classList.add("disabled");
  }

  negotiationBtn.classList.remove("disabled");
}

function showActionError(message) {
  const errorBox = document.getElementById("bookingActionError");
  if (!errorBox) return;

  errorBox.textContent = message;

  setTimeout(() => {
    errorBox.textContent = "";
  }, 3000);
}

function showChatHint() {
  const chatBody = document.getElementById("chatBody");
  if (!chatBody) return;

  const existingHint = document.getElementById("chatPendingHint");
  if (existingHint) return;

  const hint = document.createElement("div");
  hint.id = "chatPendingHint";
  hint.className = "chat-day-label";
  hint.textContent =
    "You can chat with the owner here before confirming the booking.";

  chatBody.appendChild(hint);
  chatBody.scrollTop = chatBody.scrollHeight;
}

function removeChatHint() {
  const hint = document.getElementById("chatPendingHint");
  if (hint) hint.remove();
}

function isPriceCalculated() {
  const calculatedPrice = Number(localStorage.getItem("calculated_price"));
  const bookedCapacity = Number(localStorage.getItem("booked_capacity"));
  return calculatedPrice > 0 && bookedCapacity > 0;
}

function setActionButtonsState() {
  const confirmBtn = document.querySelector(".confirm-btn-modern");
  const negotiationBtn = document.querySelector(".negotiation-btn-modern");

  if (!confirmBtn || !negotiationBtn) return;

  if (isPriceCalculated()) {
    confirmBtn.classList.remove("disabled");
  } else {
    confirmBtn.classList.add("disabled");
  }

  negotiationBtn.classList.remove("disabled");
}

function closeChat() {
  document.getElementById("chatOverlay").classList.remove("show");
}

function sendMessage() {
  const input = document.getElementById("chatMessageInput");
  const messageText = input.value.trim();
  const senderId = localStorage.getItem("user_id");

  if (!messageText) return;

  if (!chatReady || !currentRoom) {
    showActionError("Please wait a moment until the chat room is ready.");
    return;
  }

  if (!senderId) {
    showActionError("Please log in first.");
    return;
  }

  const payload = {
    roomCode: currentRoom,
    senderId: Number(senderId),
    text: messageText,
    messageType: "text",
  };

  socket.emit("send_message", payload);

  appendMessage(
    {
      message_text: messageText,
      sender_id: Number(senderId),
    },
    "sent",
  );

  input.value = "";
}

socket.on("receive_message", (data) => {
  const senderId = Number(localStorage.getItem("user_id"));

  if (Number(data.sender_id) === senderId) return;

  appendMessage(data, "received");
});

function loadChatHistory(roomCode) {
  if (!roomCode) return;

  fetch(
    `/api/chat/messages/${encodeURIComponent(roomCode)}`,
  )
    .then((res) => res.json())
    .then((data) => {
      if (!data.success) return;

      const chatBody = document.getElementById("chatBody");
      if (!chatBody) return;

      chatBody.innerHTML = `<div class="chat-day-label">Today</div>`;

      const currentUserId = Number(localStorage.getItem("user_id"));

      (data.messages || []).forEach((msg) => {
        const type =
          Number(msg.sender_id) === currentUserId ? "sent" : "received";
        appendMessage(msg, type);
      });
    })
    .catch((err) => {
      console.error("Load chat history error:", err);
    });
}

function appendMessage(data, type) {
  const chatBody = document.getElementById("chatBody");
  if (!chatBody) return;

  removeChatHint();

  const wrapper = document.createElement("div");
  wrapper.className = `chat-message ${type}`;

  const bubble = document.createElement("div");
  bubble.className = "chat-bubble";
  bubble.textContent = data.message_text || data.text || data.message || "";

  const meta = document.createElement("div");
  meta.className = "chat-meta";

  const now = new Date();
  const timeText = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  meta.textContent =
    type === "sent" ? `You • ${timeText}` : `Owner • ${timeText}`;

  wrapper.appendChild(bubble);
  wrapper.appendChild(meta);

  chatBody.appendChild(wrapper);
  chatBody.scrollTop = chatBody.scrollHeight;
}

function submitBooking() {
  const rentedVal = Number(localStorage.getItem("booked_capacity"));
  const finalPrice = Number(localStorage.getItem("calculated_price"));

  if (!rentedVal || rentedVal <= 0) {
    alert("Please calculate the price before confirming.");
    return;
  }

  if (!isPriceCalculated()) {
    showActionError("Please calculate the price first.");
    return;
  }

  const bookingData = {
    customer_id: localStorage.getItem("user_id"),
    truck_ad_id: localStorage.getItem("selected_ad_id"),
    weight_requested: rentedVal,
    price: finalPrice,
    trip_date: new Date().toISOString().slice(0, 10),
    capacityUnit: localStorage.getItem("capacityUnit"),
    pickup_location: selectedAd?.pickup_location || null,
    dropoff_location: selectedAd?.dropoff_location || null,
  };

  fetch("/book", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bookingData),
  })
    .then((res) => res.json())
    .then((result) => {
      if (!result.success) {
        alert(result.message || "Booking failed.");
        console.error("Booking response:", result);
        return;
      }

      currentRoom = result.room_code;
      chatReady = true;

      localStorage.setItem("booking_room_code", result.room_code);
      joinNegotiationRoom(result.room_code);

      removeChatHint();

      const truck = selectedAd?.truck_type || "---";
      const date = new Date().toISOString().slice(0, 10);
      const route = `${selectedAd?.pickup_location || "---"} → ${selectedAd?.dropoff_location || "---"}`;

      document.getElementById("popupTruck").textContent = truck;
      document.getElementById("popupDate").textContent = date;
      document.getElementById("popupRoute").textContent = route;
      document.getElementById("popupPrice").textContent = `SAR ${finalPrice}`;
      document.getElementById("popupStatus").textContent = "Pending";

      document.getElementById("confirmationPopup").style.display = "flex";
    })
    .catch((err) => {
      console.error("Booking request error:", err);
      alert("Server connection error while booking.");
    });
}
