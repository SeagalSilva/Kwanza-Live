import express from "express";
import path from "path";
import { fileURLToPath } from "url";

import chatRoutes from "./server/routes/chat.js";
import workstationRoutes from "./server/routes/workstation.js";
import governmentRoutes from "./server/routes/government.js";
import economyRoutes from "./server/routes/economy.js";
import landsRoutes from "./server/routes/lands.js";
import casinoRoutes from "./server/routes/casino.js";
import minesRoutes from "./server/routes/mines.js";
import forestRoutes from "./server/routes/forest.js";
import mailRoutes from "./server/routes/mail.js";
import dungeonRoutes from "./server/routes/dungeon.js";
import ptcRoutes from "./server/routes/ptc.js";
import captchaRoutes, { handleFaucetReturn } from "./server/routes/captcha.js";
import restaurantRoutes from "./server/routes/restaurant.js";
import durabilityRoutes from "./server/routes/durabilityRoutes.js";
import rewardsRoutes from "./server/routes/rewards.js";
import dropsRoutes from "./server/routes/drops.js";
import worldSyncRoutes from "./server/routes/worldSync.js";
import socialRoutes from "./server/routes/social.js";
import missionsRoutes from "./server/routes/missions.js";
import marketRoutes from "./server/routes/market.js";
import { requireMatchingIdentity } from "./server/middleware/auth.js";
import { settleAllExpiredWorkstationShifts } from "./server/services/workstationShift.js";
import { settlePastDailyPools } from "./server/services/dailyPool.js";
import { pruneExpiredDrops } from "./server/services/groundDrops.js";
import { tickAllActiveRestaurants } from "./server/services/restaurantRealtime.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json());

// Modular API routers (backed by persistent server DB)
// Verify the Firebase token whenever a request names a uid or claims admin.
app.use("/api", requireMatchingIdentity);
app.use("/api/chat", chatRoutes);
app.use("/api/workstation", workstationRoutes);
app.use("/api/government", governmentRoutes);
app.use("/api/economy", economyRoutes);
app.use("/api/lands", landsRoutes);
app.use("/api/casino", casinoRoutes);
app.use("/api/mines", minesRoutes);
app.use("/api/forest", forestRoutes);
app.use("/api/mail", mailRoutes);
app.use("/api/dungeon", dungeonRoutes);
app.use("/api/ptc", ptcRoutes);
app.use("/api/captcha", captchaRoutes);
app.use("/api/restaurant", restaurantRoutes);
app.use("/api/durability", durabilityRoutes);
app.use("/api/rewards", rewardsRoutes);
app.use("/api/drops", dropsRoutes);
app.use("/api/social", socialRoutes);
app.use("/api/missions", missionsRoutes);
app.use("/api/market", marketRoutes);
app.use("/api", worldSyncRoutes);

// Lightweight AdsLab captcha return page (avoids reloading full game)
app.get(["/faucet", "/faucet/"], handleFaucetReturn);

// Expose runtime Firebase configuration dynamically
app.get("/api/config.js", (req, res) => {
  res.type("application/javascript");
  const config = {
    apiKey: process.env.FIREBASE_API_KEY || "AIzaSyBcjcNzMLCv-jSCpy9N29GmEESVqRn_xRU",
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || "kwanzaclick.firebaseapp.com",
    databaseURL: process.env.FIREBASE_DATABASE_URL || "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: process.env.FIREBASE_PROJECT_ID || "kwanzaclick",
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "kwanzaclick.appspot.com",
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "140060118241",
    appId: process.env.FIREBASE_APP_ID || "1:140060118241:web:3fdf84bb8654844a74bba0",
    measurementId: process.env.FIREBASE_MEASUREMENT_ID || "G-QC255LPQWN"
  };
  res.send(`window.__FIREBASE_CONFIG__ = ${JSON.stringify(config)};`);
});

// Serve Service Worker with no-cache and root scope headers
app.get("/sw.js", (req, res) => {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.setHeader("Service-Worker-Allowed", "/");
  res.sendFile(path.join(__dirname, "sw.js"));
});

// Serve static assets from project root
app.use(express.static(__dirname, {
  extensions: ["html", "htm"]
}));

app.get(["/zerads.txt", "/zerads.com-12580"], (req, res) => {
  res.type("text/plain").send("zerads.com-12580");
});

// Fallback to index.html for client-side navigation
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

if (process.env.VERCEL !== "1") {
  const runScheduledPoolSettlement = () => {
    try {
      const now = Date.now();
      settleAllExpiredWorkstationShifts(now);
      settlePastDailyPools(now);
      pruneExpiredDrops(now);
    } catch (err) {
      console.warn("[pools] Scheduled settlement error:", err?.message || err);
    }
  };
  runScheduledPoolSettlement();
  setInterval(runScheduledPoolSettlement, 15_000).unref();
  setInterval(() => {
    try {
      tickAllActiveRestaurants(Date.now());
    } catch (err) {
      console.warn("[restaurant] Realtime tick error:", err?.message || err);
    }
  }, 100).unref();

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Kwanza Live dev server running at http://0.0.0.0:${PORT}`);
  });
}

export default app;
