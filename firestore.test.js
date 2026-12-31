const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_123";
const BOB_UID = "bob_456";
const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  if (testEnv) await testEnv.clearFirestore();
});

test("Unauthenticated users cannot read or write Mehfil collections", async () => {
  const unauth = testEnv.unauthenticatedContext().firestore();
  await assertFails(unauth.collection("rooms").where("status", "==", "LIVE").get());
  await assertFails(unauth.collection("posts").where("visibility", "==", "PUBLIC").get());
  await assertFails(unauth.collection("ludo_games").where("status", "in", ["WAITING", "PLAYING"]).get());
  await assertFails(unauth.collection("users").doc(ALICE_UID).get());
});

test("User profile: owner can create/update; cross-user update and ghost fields denied", async () => {
  const alice = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bob = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 1000);

  await assertSucceeds(
    alice.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Aarav",
      handle: "aarav",
      bio: "Evening poetry & chai",
      roomsHosted: 0,
      gamesWon: 0,
      postsCount: 0,
      createdAt: now,
      updatedAt: now,
    })
  );

  await assertSucceeds(
    alice.collection("users").doc(ALICE_UID).update({
      bio: "Host of Late Night Mehfil",
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Cross-user read ok (no PII), cross-user write denied
  await assertSucceeds(bob.collection("users").doc(ALICE_UID).get());
  await assertFails(bob.collection("users").doc(ALICE_UID).update({ bio: "hijacked", updatedAt: now }));

  // Ghost field denied
  await assertFails(
    alice.collection("users").doc(ALICE_UID).update({ isAdmin: true, updatedAt: now })
  );
});

test("Voice rooms: valid seat capacities (4,6,8,10,12) allowed; invalid capacity denied; seats & mute rules enforced", async () => {
  const alice = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bob = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 1000);

  // Invalid capacity 5 rejected
  await assertFails(
    alice.collection("rooms").doc("room_bad").set({
      hostId: ALICE_UID,
      hostName: "Aarav",
      title: "Bad Room",
      topic: "Chat",
      description: "",
      seatCount: 5,
      occupiedCount: 0,
      status: "LIVE",
      livekitRoomName: "mehfil-room-bad",
      createdAt: now,
      updatedAt: now,
    })
  );

  // Valid 8-seat room succeeds
  await assertSucceeds(
    alice.collection("rooms").doc("room_1").set({
      hostId: ALICE_UID,
      hostName: "Aarav",
      title: "Midnight Ghazal",
      topic: "Music",
      description: "Open mic evening",
      seatCount: 8,
      occupiedCount: 0,
      status: "LIVE",
      livekitRoomName: "mehfil-room-1",
      createdAt: now,
      updatedAt: now,
    })
  );

  // Filtered list query matches Kotlin client
  await assertSucceeds(bob.collection("rooms").where("status", "==", "LIVE").get());

  // Unfiltered list query denied
  await assertFails(bob.collection("rooms").get());

  // Bob joins seat 1
  await assertSucceeds(
    bob.collection("rooms").doc("room_1").collection("seats").doc("1").set({
      seatIndex: 1,
      roomId: "room_1",
      hostId: ALICE_UID,
      userId: BOB_UID,
      displayName: "Zoya",
      muted: true,
      speaking: false,
      role: "SPEAKER",
      joinedAt: now,
      updatedAt: now,
    })
  );

  // Bob toggles own mic mute
  await assertSucceeds(
    bob.collection("rooms").doc("room_1").collection("seats").doc("1").update({
      muted: false,
      speaking: true,
      updatedAt: new Date(Date.now() - 200),
    })
  );

  // Seat query matches Kotlin client filter
  await assertSucceeds(
    alice.collection("rooms").doc("room_1").collection("seats").where("roomId", "==", "room_1").get()
  );

  // Host Alice can mute Bob
  await assertSucceeds(
    alice.collection("rooms").doc("room_1").collection("seats").doc("1").update({
      muted: true,
      speaking: false,
      updatedAt: new Date(Date.now() - 100),
    })
  );
});

test("Posts, likes, and comments enforce ownership and increment rules", async () => {
  const alice = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bob = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 1000);

  await assertSucceeds(
    alice.collection("posts").doc("post_1").set({
      authorId: ALICE_UID,
      authorName: "Aarav",
      authorHandle: "aarav",
      caption: "First Mehfil moment!",
      visibility: "PUBLIC",
      likesCount: 0,
      commentsCount: 0,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Bob likes post_1 and increments likesCount by +1
  await assertSucceeds(
    bob.collection("posts").doc("post_1").collection("likes").doc(BOB_UID).set({
      postId: "post_1",
      userId: BOB_UID,
      createdAt: now,
    })
  );
  await assertSucceeds(
    bob.collection("posts").doc("post_1").update({
      likesCount: 1,
      updatedAt: now,
    })
  );

  // Arbitrary likes jump denied
  await assertFails(
    bob.collection("posts").doc("post_1").update({
      likesCount: 99,
      updatedAt: now,
    })
  );

  // Bob adds comment
  await assertSucceeds(
    bob.collection("posts").doc("post_1").collection("comments").doc("c_1").set({
      postId: "post_1",
      authorId: BOB_UID,
      authorName: "Zoya",
      text: "Beautiful vibe!",
      createdAt: now,
    })
  );

  // Bob cannot delete Alice's post
  await assertFails(bob.collection("posts").doc("post_1").delete());
});

test("Ludo game: create, join, start, move, and terminal finish lock", async () => {
  const alice = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bob = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 1000);
  const tokens = Array(16).fill(-1);

  // Invalid lowercase room code denied
  await assertFails(
    alice.collection("ludo_games").doc("ludo_bad_code").set({
      hostId: ALICE_UID,
      hostName: "Aarav",
      title: "Bad Code",
      roomCode: "abc1",
      maxPlayers: 2,
      status: "WAITING",
      turnColor: 0,
      diceValue: 0,
      mustMove: false,
      lastAction: "Waiting",
      playerUids: [ALICE_UID, "", "", ""],
      playerNames: ["Aarav", "", "", ""],
      tokens,
      turnCount: 0,
      createdAt: now,
      updatedAt: now,
    })
  );

  await assertSucceeds(
    alice.collection("ludo_games").doc("ludo_1").set({
      hostId: ALICE_UID,
      hostName: "Aarav",
      title: "Royal Ludo",
      roomCode: "RM7K4P",
      maxPlayers: 4,
      status: "WAITING",
      turnColor: 0,
      diceValue: 0,
      mustMove: false,
      lastAction: "Table opened by Aarav",
      playerUids: [ALICE_UID, "", "", ""],
      playerNames: ["Aarav", "", "", ""],
      tokens,
      turnCount: 0,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Filtered lookup by roomCode matching Kotlin client
  await assertSucceeds(
    bob.collection("ludo_games")
      .where("status", "in", ["WAITING", "PLAYING", "FINISHED"])
      .where("roomCode", "==", "RM7K4P")
      .get()
  );

  await assertSucceeds(
    bob.collection("ludo_games").doc("ludo_1").update({
      playerUids: [ALICE_UID, BOB_UID, "", ""],
      playerNames: ["Aarav", "Zoya", "", ""],
      lastAction: "Zoya joined Green",
      updatedAt: now,
    })
  );

  await assertSucceeds(
    alice.collection("ludo_games").doc("ludo_1").update({
      status: "PLAYING",
      turnColor: 0,
      lastAction: "Match started!",
      updatedAt: now,
    })
  );

  await assertSucceeds(
    alice.collection("ludo_games").doc("ludo_1").update({
      status: "FINISHED",
      winnerUid: ALICE_UID,
      winnerName: "Aarav",
      turnCount: 24,
      lastAction: "Aarav wins!",
      updatedAt: now,
    })
  );

  // Terminal state lock rejects updates after FINISHED
  await assertFails(
    bob.collection("ludo_games").doc("ludo_1").update({
      diceValue: 6,
      updatedAt: now,
    })
  );
});

test("Social features: user search, follows, private DM isolation, and notifications", async () => {
  const alice = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bob = testEnv.authenticatedContext(BOB_UID).firestore();
  const charlie = testEnv.authenticatedContext("charlie_789").firestore();
  const now = new Date(Date.now() - 1000);

  await assertSucceeds(
    alice.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Aarav",
      handle: "aarav",
      bio: "Hello",
      roomsHosted: 0,
      gamesWon: 0,
      postsCount: 0,
      followersCount: 0,
      followingCount: 0,
      online: true,
      lastActiveAt: now,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Signed-in directory list and username search queries match Kotlin client
  await assertSucceeds(bob.collection("users").limit(50).get());
  await assertSucceeds(
    bob.collection("users").where("handle", ">=", "aa").where("handle", "<=", "aa\uf8ff").get()
  );
  // Unauthenticated directory list denied
  const unauth = testEnv.unauthenticatedContext().firestore();
  await assertFails(unauth.collection("users").limit(50).get());

  // Bob follows Alice and increments followersCount by 1
  await assertSucceeds(
    bob.collection("users").doc(ALICE_UID).collection("followers").doc(BOB_UID).set({
      followerId: BOB_UID,
      targetUserId: ALICE_UID,
      createdAt: now,
    })
  );
  await assertSucceeds(
    bob.collection("users").doc(ALICE_UID).update({
      followersCount: 1,
      updatedAt: now,
    })
  );

  // Bob notifies Alice about follow
  await assertSucceeds(
    bob.collection("users").doc(ALICE_UID).collection("notifications").doc("n_1").set({
      recipientId: ALICE_UID,
      actorId: BOB_UID,
      actorName: "Zoya",
      type: "FOLLOW",
      text: "started following you",
      refId: BOB_UID,
      read: false,
      createdAt: now,
    })
  );

  // Charlie cannot read Alice's notifications
  await assertFails(
    charlie.collection("users").doc(ALICE_UID).collection("notifications").doc("n_1").get()
  );

  // Alice and Bob share a private conversation
  const convId = [ALICE_UID, BOB_UID].sort().join("_");
  await assertSucceeds(
    alice.collection("conversations").doc(convId).set({
      participantUids: [ALICE_UID, BOB_UID],
      participantNames: { [ALICE_UID]: "Aarav", [BOB_UID]: "Zoya" },
      lastMessage: "Hey Zoya!",
      lastSenderId: ALICE_UID,
      createdAt: now,
      updatedAt: now,
    })
  );
  await assertSucceeds(
    alice.collection("conversations").doc(convId).collection("messages").doc("m_1").set({
      conversationId: convId,
      participantUids: [ALICE_UID, BOB_UID],
      senderId: ALICE_UID,
      senderName: "Aarav",
      recipientId: BOB_UID,
      text: "Hey Zoya!",
      createdAt: now,
    })
  );

  // Charlie cannot read Alice & Bob's DM conversation or messages
  await assertFails(charlie.collection("conversations").doc(convId).get());
  await assertFails(
    charlie.collection("conversations").doc(convId).collection("messages").doc("m_1").get()
  );
});

test("Zero-trust economy: clients cannot write balances, transactions, gifts, VIP plans, admins, or escalate vipTier", async () => {
  const alice = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bob = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 1000);

  await assertSucceeds(
    alice.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Aarav",
      handle: "aarav",
      bio: "Hello",
      roomsHosted: 0,
      gamesWon: 0,
      postsCount: 0,
      vipTier: "NONE",
      selectedFrame: "NONE",
      selectedChatEffect: "NONE",
      createdAt: now,
      updatedAt: now,
    })
  );

  // Clients cannot write to wallets, transactions, gifts, vip_plans, admins, or gift_events
  await assertFails(alice.collection("wallets").doc(ALICE_UID).set({ userId: ALICE_UID, balance: 99999 }));
  await assertFails(alice.collection("transactions").doc("tx_fake").set({ userId: ALICE_UID, amount: 9999, balanceAfter: 9999 }));
  await assertFails(alice.collection("gifts").doc("gift_free").set({ name: "Free", coinCost: 0, active: true }));
  await assertFails(alice.collection("vip_plans").doc("vip_free").set({ tier: "ROYAL", coinPrice: 0 }));
  await assertFails(alice.collection("admins").doc(ALICE_UID).set({ active: true }));
  await assertFails(
    alice.collection("rooms").doc("room_1").collection("gift_events").doc("ev_1").set({
      roomId: "room_1",
      senderId: ALICE_UID,
      recipientId: BOB_UID,
      giftId: "gift_rose",
      animationType: "ROSE",
      quantity: 1,
      createdAt: now,
    })
  );

  // Non-VIP user cannot self-escalate vipTier or equip VIP-only frame
  await assertFails(
    alice.collection("users").doc(ALICE_UID).update({ vipTier: "ROYAL", updatedAt: now })
  );
  await assertFails(
    alice.collection("users").doc(ALICE_UID).update({ selectedFrame: "ROYAL_AURA", updatedAt: now })
  );

  // Cross-user wallet read denied
  await assertFails(bob.collection("wallets").doc(ALICE_UID).get());
  await assertFails(bob.collection("admins").doc(ALICE_UID).get());
});

