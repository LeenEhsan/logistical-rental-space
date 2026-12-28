let map;
let truckMarker;

let pickupMarker;
let dropoffMarker;

let directionsService;
let directionsRenderer;

let activeShipmentId = null;
let pollingTimer = null;

let mapReady = false;
let pendingStartShipmentId = null;

const shipmentsById = {};

let fallbackLine = null;

function setInfoPanel({ title, status, eta, updated }) {
  const titleEl = document.getElementById("infoTitle");
  const statusEl = document.getElementById("infoStatus");
  const etaEl = document.getElementById("infoEta");
  const updatedEl = document.getElementById("infoUpdated");

  if (titleEl && title !== undefined) titleEl.textContent = title;
  if (statusEl && status !== undefined) statusEl.textContent = status;
  if (etaEl && eta !== undefined) etaEl.textContent = eta;
  if (updatedEl && updated !== undefined) updatedEl.textContent = updated;
}

function normalizePlace(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";

  const lower = s.toLowerCase();

  const fixes = {
    khouber: "Khobar, Saudi Arabia",
    khober: "Khobar, Saudi Arabia",
    khobar: "Khobar, Saudi Arabia",
    jeddah: "Jeddah, Saudi Arabia",
    jedah: "Jeddah, Saudi Arabia",
    hail: "Hail, Saudi Arabia",
    "ha'il": "Hail, Saudi Arabia",
    riyadh: "Riyadh, Saudi Arabia",
    dammam: "Dammam, Saudi Arabia",
  };

  if (fixes[lower]) return fixes[lower];
  if (lower.includes("saudi")) return s;

  return `${s}, Saudi Arabia`;
}

function updateCardDistanceAndTravelTime(
  shipmentId,
  distanceText,
  travelTimeText,
) {
  const card = document.querySelector(
    `.shipment-card[data-shipment-id="${shipmentId}"]`,
  );
  if (!card) return;

  const distanceEl = card.querySelector(".distance-text");
  if (distanceEl) distanceEl.textContent = distanceText || "N/A";

  const etaEl = card.querySelector(".eta-text");
  if (etaEl) etaEl.textContent = travelTimeText || "N/A";
}

window.initMap = function initMap() {
  const initialPosition = { lat: 24.7136, lng: 46.6753 };

  map = new google.maps.Map(document.getElementById("map"), {
    center: initialPosition,
    zoom: 6,
  });

  truckMarker = new google.maps.Marker({
    position: initialPosition,
    map,
    title: "Truck (Simulated)",
    zIndex: 9888,
    icon: {
      url: "../Photo/deliveryTruck.png",
      scaledSize: new google.maps.Size(38, 38),
    },
  });

  pickupMarker = new google.maps.Marker({ map, title: "Pickup" });
  dropoffMarker = new google.maps.Marker({ map, title: "Dropoff" });

  directionsService = new google.maps.DirectionsService();
  directionsRenderer = new google.maps.DirectionsRenderer({
    map,
    suppressMarkers: true,
    preserveViewport: false,
  });

  mapReady = true;

  if (pendingStartShipmentId) {
    startTracking(pendingStartShipmentId);
    pendingStartShipmentId = null;
  }

  setInfoPanel({
    title: "Select a shipment",
    status: "-",
    eta: "-",
    updated: "-",
  });
};

document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(window.location.search);
  const shipmentFromNotification = params.get("shipment");
  const listEl = document.getElementById("shipmentsList");
  const emptyEl = document.getElementById("shipmentsEmpty");

  if (shipmentFromNotification && shipmentsById[shipmentFromNotification]) {
    startTracking(shipmentFromNotification);
  }

  if (!listEl) {
    console.error("shipmentsList container not found in HTML.");
    return;
  }

  const customerId = localStorage.getItem("user_id");
  const userType = localStorage.getItem("user_type");

  if (!customerId) {
    if (emptyEl) emptyEl.textContent = "Please login first.";
    return;
  }

  // Only customers should use this page
  if (userType && userType !== "Customer") {
    if (emptyEl)
      emptyEl.textContent = "Tracking page is for Customer accounts.";
    return;
  }

  loadMyShipments(customerId);
});

async function loadMyShipments(customerId) {
  const listEl = document.getElementById("shipmentsList");
  const emptyEl = document.getElementById("shipmentsEmpty");

  try {
    const res = await fetch(
      `/api/my-shipments?customer_id=${encodeURIComponent(customerId)}`,
    );
    const data = await res.json();

    if (!data || data.success !== true) {
      if (emptyEl)
        emptyEl.textContent = data?.message || "Failed to load shipments.";
      return;
    }

    const allShipments = data.shipments || [];

    const shipments = allShipments.filter((s) => {
      const status = String(s.status || "").toLowerCase();
      return status.includes("approved") || status.includes("in transit");
    });

    const countEl = document.getElementById("shipmentsCount");
    if (countEl) countEl.textContent = shipments.length;

    if (shipments.length === 0) {
      if (emptyEl) {
        emptyEl.textContent = "No trackable shipments available yet.";
      }
      return;
    }

    shipments.forEach((s) => {
      shipmentsById[String(s.shipment_id)] = s;
    });

    listEl.innerHTML = "";

    shipments.forEach((s, idx) => {
      const shipmentId = String(s.shipment_id);

      const card = document.createElement("div");
      card.className = "shipment-card";
      card.dataset.shipmentId = shipmentId;
      if (idx === 0) card.classList.add("active-card");

      const badge = badgeInfo(s.status);

      card.innerHTML = `
        <div class="shipment-header">

          <div class="shipment-id-box">
            <i class="bi bi-box-seam"></i>
            <span class="shipment-id">#${escapeHtml(shipmentId)}</span>
          </div>

          <span class="shipment-owner center-owner">${escapeHtml(
            s.truck_owner_name || "Truck Owner",
          )}</span>

          <span class="status-badge ${badge.className}">${escapeHtml(badge.text)}</span>

        </div>

        <div class="route-wrapper">
          <div class="shipment-route">
            <div class="route-indicator">
              <span class="dot active"></span>
              <div class="route-line active"></div>
              <i class="bi bi-truck-front route-icon"></i>
              <div class="route-line"></div>
              <span class="dot"></span>
            </div>

            <div class="route-addresses">
              <p class="route-from">${escapeHtml(s.pickup_location || "-")}</p>
              <p class="route-to">${escapeHtml(s.dropoff_location || "-")}</p>
            </div>
          </div>

          <div class="route-side-info">
            <div class="info-item">
              <i class="bi bi-signpost-2-fill distance-icon"></i>
              <span><strong>Distance: </strong><span class="distance-text">${escapeHtml(formatDistance(s.route_distance))}</span></span>
            </div>

            <div class="info-item">
              <i class="bi bi-clock-fill time-icon"></i>
              <span><strong>Estimated travel time: </strong><span class="eta-text">Calculating...</span></span>
            </div>
          </div>

        </div>
      `;

      card.addEventListener("click", () => {
        document
          .querySelectorAll(".shipment-card")
          .forEach((c) => c.classList.remove("active-card"));
        card.classList.add("active-card");
        startTracking(shipmentId);
      });

      listEl.appendChild(card);
    });

    startTracking(String(shipments[0].shipment_id));
  } catch (err) {
    console.error("loadMyShipments error:", err);
    const countEl = document.getElementById("shipmentsCount");
    if (countEl) countEl.textContent = "0";
    const emptyEl2 = document.getElementById("shipmentsEmpty");
    if (emptyEl2)
      emptyEl2.textContent = "Error loading shipments. Check console.";
  }
}

//
async function startTracking(shipmentId) {
  activeShipmentId = shipmentId;

  const shipment = shipmentsById[String(shipmentId)];
  const status = String(shipment?.status || "")
    .toLowerCase()
    .trim();
  const badge = badgeInfo(shipment?.status);

  setInfoPanel({
    title: `Shipment #${shipmentId}`,
    status: badge.text,
    eta: "Calculating...",
    updated: "-",
  });

  if (!mapReady || !truckMarker || !map) {
    pendingStartShipmentId = shipmentId;
    return;
  }

  const fullPath = await drawRouteForShipment(shipmentId);

  if (status === "pending" || status === "rejected") {
    if (routeAnimationTimer) clearInterval(routeAnimationTimer);
    stopSimulation(shipmentId);
    placeTruckAtPickup(shipment);
    return;
  }

  if ((status === "approved" || status === "in transit") && fullPath) {
    startPolling(shipmentId);

    if (status === "approved") {
      startSimulation(shipmentId);
      animateTruckOnRoute(shipmentId, fullPath);
    }
  }
}

async function placeTruckAtPickup(shipment) {
  try {
    if (shipment.pickup_lat && shipment.pickup_lng) {
      const pos = {
        lat: Number(shipment.pickup_lat),
        lng: Number(shipment.pickup_lng),
      };

      truckMarker.setPosition(pos);
      map.panTo(pos);
      return;
    }

    if (shipment.pickup_location) {
      const coords = await geocodeAddress(shipment.pickup_location);
      truckMarker.setPosition(coords);
      map.panTo(coords);
    }
  } catch (err) {
    console.log("Could not place truck at pickup:", err.message);
  }
}

async function stopSimulation(shipmentId) {
  try {
    await fetch(`/api/sim/stop/${shipmentId}`, {
      method: "POST",
    });
  } catch (e) {
    console.log("Stop simulation error:", e.message);
  }

  if (pollingTimer) {
    clearInterval(pollingTimer);
    pollingTimer = null;
  }
}

function geocodeAddress(address) {
  return new Promise((resolve, reject) => {
    if (!window.google || !google.maps || !google.maps.Geocoder) {
      return reject(new Error("Geocoder not available"));
    }

    const geocoder = new google.maps.Geocoder();
    geocoder.geocode(
      { address: normalizePlace(address), region: "SA" },
      (results, status) => {
        if (status === "OK" && results && results[0]) {
          const loc = results[0].geometry.location;
          resolve({ lat: loc.lat(), lng: loc.lng() });
        } else {
          reject(new Error(`Geocode failed: ${status}`));
        }
      },
    );
  });
}

function clearFallbackLine() {
  if (fallbackLine) {
    fallbackLine.setMap(null);
    fallbackLine = null;
  }
}

function drawFallbackLine(p1, p2) {
  clearFallbackLine();

  fallbackLine = new google.maps.Polyline({
    path: [p1, p2],
    map,
  });

  const bounds = new google.maps.LatLngBounds();
  bounds.extend(p1);
  bounds.extend(p2);
  map.fitBounds(bounds);
}

async function drawRouteForShipment(shipmentId) {
  const s = shipmentsById[String(shipmentId)];
  if (!s || !directionsService || !directionsRenderer) return null;

  clearFallbackLine();

  return new Promise((resolve) => {
    directionsService.route(
      {
        origin: normalizePlace(s.pickup_location || ""),
        destination: normalizePlace(s.dropoff_location || ""),
        travelMode: google.maps.TravelMode.DRIVING,
      },
      (result, status) => {
        if (status !== "OK" || !result) {
          resolve(null);
          return;
        }

        directionsRenderer.setDirections(result);

        const fullPath = result.routes[0].overview_path;

        try {
          const leg = result.routes[0].legs[0];

          pickupMarker.setPosition(leg.start_location);
          dropoffMarker.setPosition(leg.end_location);

          const distanceText = leg?.distance?.text || "N/A";
          const travelTimeText = leg?.duration?.text || "N/A";

          setInfoPanel({ eta: travelTimeText });
          updateCardDistanceAndTravelTime(
            shipmentId,
            distanceText,
            travelTimeText,
          );
        } catch (e) {}

        resolve(fullPath);
      },
    );
  });
}

async function startSimulation(shipmentId) {
  const s = shipmentsById[String(shipmentId)];

  const hasPickupCoords =
    s &&
    s.pickup_lat != null &&
    s.pickup_lng != null &&
    s.pickup_lat !== "" &&
    s.pickup_lng !== "";

  let body = null;

  if (hasPickupCoords) {
    body = JSON.stringify({
      lat: Number(s.pickup_lat),
      lng: Number(s.pickup_lng),
    });
  } else {
    try {
      if (s && s.pickup_location) {
        const coords = await geocodeAddress(s.pickup_location);
        body = JSON.stringify(coords);
      }
    } catch (e) {
      console.warn(
        "Pickup geocode failed; server will start from default (Riyadh).",
        e.message,
      );
      body = null;
    }
  }

  try {
    const res = await fetch(`/api/sim/start/${shipmentId}`, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body || undefined,
    });

    const data = await res.json();
    if (!data || data.success !== true) {
      console.error("Simulation start failed:", data);
    }
  } catch (err) {
    console.error("Failed to start simulation:", err);
  }
}

function startPolling(shipmentId) {
  if (pollingTimer) clearInterval(pollingTimer);

  fetchAndUpdate(shipmentId);

  pollingTimer = setInterval(() => {
    if (activeShipmentId === shipmentId) {
      fetchAndUpdate(shipmentId);
    }
  }, 3001);
}

async function fetchAndUpdate(shipmentId) {
  try {
    const res = await fetch(`/api/shipments/${shipmentId}/location`);
    const data = await res.json();

    if (!data || data.success !== true) {
      console.error("No location:", data);
      return;
    }

    const lat = Number(data.lat);
    const lng = Number(data.lng);

    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      console.error("Invalid lat/lng received:", data);
      return;
    }

    const pos = { lat, lng };

    truckMarker.setPosition(pos);
    map.panTo(pos);

    const updatedText = data.updatedAt
      ? String(data.updatedAt).replace("T", " ").split(".")[0]
      : "Now";

    setInfoPanel({ updated: updatedText });
  } catch (err) {
    console.error("Tracking fetch failed:", err);
  }
}

function badgeInfo(status) {
  const s = String(status || "").toLowerCase();

  if (s.includes("in transit")) {
    return { className: "transit", text: "In Transit" };
  }

  if (s.includes("approved")) {
    return { className: "delivery", text: "Approved" };
  }

  if (s.includes("rejected")) {
    return { className: "pending", text: "Rejected" };
  }

  return { className: "pending", text: "Pending" };
}

function formatDistance(d) {
  const n = Number(d);
  if (!Number.isFinite(n) || n <= 0) return "N/A";
  return `${n} km`;
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

window.addEventListener("load", () => {
  const waitForGoogle = setInterval(() => {
    if (window.google && google.maps) {
      clearInterval(waitForGoogle);
      initMap();
    }
  }, 100);
});

let routeAnimationTimer = null;

function animateTruckOnRoute(shipmentId, path) {
  if (!path || path.length === 0) return;

  if (routeAnimationTimer) {
    clearInterval(routeAnimationTimer);
  }

  let index = 0;

  routeAnimationTimer = setInterval(async () => {
    if (index >= path.length) {
      clearInterval(routeAnimationTimer);
      return;
    }

    const point = path[index];

    const pos = {
      lat: point.lat(),
      lng: point.lng(),
    };

    truckMarker.setPosition(pos);
    map.panTo(pos);

    try {
      await fetch(`/api/sim/update/${shipmentId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pos),
      });
    } catch (e) {
      console.log("Update error:", e.message);
    }

    index++;
  }, 2000);
}
