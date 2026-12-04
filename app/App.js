import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import Purchases from "react-native-purchases";
import * as Notifications from "expo-notifications";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, BackHandler, Easing, FlatList, Image, Keyboard, Linking, Platform, Pressable, SafeAreaView, ScrollView, StatusBar as RNStatusBar, StyleSheet, useWindowDimensions, Text, TextInput, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import CHARS from "./src/chars";

// 中継サーバーのアドレス。空のままだと「お試しモード」（AIを使わない仮の返事）で動く
const API_URL = "https://ishiken-talk.motonory.workers.dev";
const SITE = "https://motonory-a.github.io/ishiken369/";
// Web版ではWebViewが使えないので読み込まない(サイトは新しいタブで開く)
const WebView = Platform.OS === "web" ? null : require("react-native-webview").WebView;
const LINE_URL = "https://lin.ee/zapyKLV";
const BY = new Map(CHARS.map(c => [c.n, c]));
const COLOR = { "緑": "#79c99a", "茶": "#b88a5a", "ピンク": "#f4a5c4", "赤": "#df5f6c", "黒": "#4b4a59", "白": "#d9d2e6", "青": "#4f6fd8", "黄": "#f1cf55", "透明": "#bcd6ec", "水色": "#86d0e8", "虹": "#c9a7f0", "紫": "#a07ae0", "橙": "#f2a057", "金銀": "#d4bf78" };
const colorOf = c => COLOR[c.color] || "#c9b2ff";
const face = c => `${SITE}img/bust/${c.n}.webp`;
const C = { bg: "#FAF8FF", card: "#FFFFFF", ink: "#2F355B", sub: "#6F6A8A", line: "#E5D9F7", pri: "#9C83E0", pink: "#E2799F", lav: "#DCCFFB", rose: "#F7D9E6", aqua: "#D8F1F7", gold: "#C5A46D" };

const store = {
  async get(k, d) { try { const v = await AsyncStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  async set(k, v) { try { await AsyncStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const STYLES = [["senpai", "先輩"], ["san", "さん"], ["kun", "くん"], ["chan", "ちゃん"], ["none", "呼び捨て"]];
const callOf = u => { const n = (u.name || "").trim(); const f = { senpai: "先輩", san: "さん", kun: "くん", chan: "ちゃん", none: "" }[u.style] ?? "先輩"; return n ? n + f : (u.style === "senpai" ? "先輩" : "あなた"); };
const newId = () => "u-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

async function api(path, body) {
  const r = await fetch(API_URL + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const d = await r.json();
  return { ok: r.ok, code: r.status, ...d };
}
// お試しモード：無料5回・推し1人の決まりだけ手元でまねる
const demo = { used: 0, oshi: null };
async function send(userId, charNo, messages, user) {
  if (API_URL) return api("/chat", { userId, charNo, messages, user });
  if (demo.oshi && demo.oshi !== charNo) return { ok: false, error: "pass_required" };
  if (demo.used >= 5) return { ok: false, error: "limit" };
  demo.oshi = demo.oshi || charNo; demo.used++;
  const c = BY.get(charNo);
  return { ok: true, reply: `（お試しモード）${callOf(user)}、${c.name}だよ。サーバーにつなぐと、ここに本物の返事が届くよ。`, status: { left: 5 - demo.used, limit: 5, pass: false, oshi: demo.oshi } };
}

// 毎日決まった時刻のあいさつ通知（スマホの中で予約する。サーバーは使わない）。時刻は利用者が選ぶ（初期は7:30）
const CAN_NOTIFY = Platform.OS !== "web";
const MORNING = [
  "{c}、おはよう！今日も部室で待ってるね",
  "おはよう、{c}。よく眠れた？",
  "{c}、朝だよ〜。今日の予定を教えてほしいな",
  "おはよう！今日の{c}に合いそうな石、考えておくね",
  "{c}、おはようございます。無理しすぎないでね",
  "おはよう、{c}。窓の外、どんな空？",
  "{c}、起きてる？ちょっとだけ話そうよ",
  "おはよう！昨日の続き、聞かせてくれる？",
  "{c}、今日もいってらっしゃい。帰ってきたらまた話そうね",
  "おはよう、{c}。朝ごはん、ちゃんと食べた？"
];
const NOON = [
  "{c}、こんにちは！お昼ごはん、何食べた？",
  "{c}、ひと休みしてる？ちょっとだけ話そうよ",
  "こんにちは、{c}。午後もいっしょにがんばろうね",
  "{c}、部室でお茶いれたよ。話しに来ない？",
  "こんにちは！{c}の今日の調子、聞かせてほしいな"
];
const NIGHT = [
  "{c}、今日もおつかれさま！どんな一日だった？",
  "おかえり、{c}。部室で待ってたよ",
  "{c}、今日のこと、少しだけ聞かせて？",
  "おつかれさま、{c}。ゆっくり休んでね",
  "{c}、寝る前にちょっとだけ話そうよ"
];
const TIMES = [[7, 0], [7, 30], [8, 0], [12, 0], [18, 0], [21, 0], [22, 0]];
const hm = t => `${t[0]}:${String(t[1]).padStart(2, "0")}`;
const linesFor = h => (h < 11 ? MORNING : h < 17 ? NOON : NIGHT);
if (CAN_NOTIFY) Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
async function scheduleMorning(on, char, user, time = [7, 30]) {
  if (!CAN_NOTIFY) return false;
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!on || !char) return true;
  if (Platform.OS === "android") await Notifications.setNotificationChannelAsync("morning", { name: "部員からのあいさつ", importance: Notifications.AndroidImportance.DEFAULT });
  const perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted && perm.status !== "granted") return false;
  const call = callOf(user); const now = new Date();
  for (let d = 0; d < 14; d++) {          // 2週間分を毎日ちがう言葉で予約（アプリを開くたびに予約し直す）
    const t = new Date(now); t.setDate(now.getDate() + d); t.setHours(time[0], time[1], 0, 0);
    if (t <= now) continue;
    const L = linesFor(time[0]);
    const line = L[(t.getDate() + char.n) % L.length].replace("{c}", call);
    await Notifications.scheduleNotificationAsync({ content: { title: char.name, body: line, data: { charNo: char.n } }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: t, channelId: "morning" } });
  }
  return true;
}

// 部員パス（RevenueCat）。公開キーはアプリに入れてよいキー（goog_… / appl_…）。秘密キーはサーバーだけが持つ
const RC_KEYS = { android: "goog_AOmtqvqndujoxREUGdoSARJPZME", ios: "" };
const RC_KEY = RC_KEYS[Platform.OS] || "";
const MANAGE_URL = Platform.OS === "ios" ? "https://apps.apple.com/account/subscriptions" : "https://play.google.com/store/account/subscriptions";
// RevenueCat の「いまの品ぞろえ」から、部員パス（月額）と特別部員（識別子 special）を取り出す。値段もストアから読む
function usePass(userId, setStatus) {
  const [pkgs, setPkgs] = useState({ pass: null, special: null });
  const [active, setActive] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const can = !!RC_KEY && Platform.OS !== "web";
  useEffect(() => { if (!can || !userId) return; (async () => {
    try {
      Purchases.configure({ apiKey: RC_KEY, appUserID: userId });
      const o = await Purchases.getOfferings();
      const all = o.current?.availablePackages || [];
      const isSp = p => p.identifier === "special" || /special/.test(p.product?.identifier || "");
      setPkgs({ pass: o.current?.monthly || all.find(p => !isSp(p)) || null, special: all.find(isSp) || null });
      const info = await Purchases.getCustomerInfo();
      setActive(info.activeSubscriptions || []);
    } catch {}
  })(); }, [userId]);
  const sync = async () => { try { const r = await api("/sync", { userId }); if (r.status) setStatus(r.status); return r.status?.tier || "free"; } catch { return "free"; } };
  const buy = async (kind, tier) => {
    const pkg = pkgs[kind]; if (!pkg || busy) return; setBusy(true); setMsg("");
    try {
      // 部員パスから特別部員へ（またはその逆）は、Google Play では今の定期購入を切り替える。
      // 切り替えは、サーバーでも部員と確認できているときだけ(期限切れの古い購入を切り替え元にしない)
      const old = tier && tier !== "free" ? active.find(id => id.split(":")[0] !== pkg.product.identifier.split(":")[0]) : null;
      const change = Platform.OS === "android" && old ? { oldProductIdentifier: old.split(":")[0] } : null;
      const r = change ? await Purchases.purchasePackage(pkg, null, change) : await Purchases.purchasePackage(pkg);
      setActive(r?.customerInfo?.activeSubscriptions || active);
      const t = await sync();
      setMsg(t === kind ? (kind === "special" ? "特別部員になりました。ようこそ！" : "部員になりました。ようこそ！") : "購入を確認しています。少し待ってから開き直してください。");
    }
    catch (e) { if (!e?.userCancelled) setMsg(`購入できませんでした。時間をおいてもう一度お試しください。（${e?.code || e?.message || "不明"}）`); }
    setBusy(false);
  };
  const restore = async () => {
    if (busy) return; setBusy(true); setMsg("");
    try { const info = await Purchases.restorePurchases(); setActive(info?.activeSubscriptions || []); const t = await sync(); setMsg(t !== "free" ? `${t === "special" ? "特別部員" : "部員パス"}を復元しました。` : "復元できる定期購入が見つかりませんでした。"); }
    catch { setMsg("復元できませんでした。時間をおいてもう一度お試しください。"); }
    setBusy(false);
  };
  return { can, price: pkgs.pass?.product?.priceString || "", priceSp: pkgs.special?.product?.priceString || "", ready: !!pkgs.pass, readySp: !!pkgs.special, busy, msg, buy, restore };
}

export default function App() {
  const [userId, setUserId] = useState(null);
  const [screen, setScreen] = useState("home");
  const [oshi, setOshi] = useState(null);
  const [talk, setTalk] = useState(null);
  const [status, setStatus] = useState({ left: 0, limit: 0, pass: false });
  const [plans, setPlans] = useState(null);  // 回数はサーバーの /plans から読む（アプリに書き込まない）
  const [user, setUser] = useState({ name: "", style: "senpai" });

  useEffect(() => { (async () => {
    let id = await store.get("userId", null);
    if (!id) { id = newId(); await store.set("userId", id); }
    setUserId(id);
    setOshi(await store.get("oshi", null));
    setUser(await store.get("user", { name: "", style: "senpai" }));
    if (API_URL) { try { setStatus(await api(`/status?userId=${id}`)); } catch {} try { setPlans(await api("/plans")); } catch {} }
  })(); }, []);

  const saveUser = async u => { setUser(u); await store.set("user", u); };
  const choose = async n => { setOshi(n); await store.set("oshi", n); setTalk(n); setScreen("chat"); };

  const pass = usePass(userId, setStatus);
  const [morning, setMorning] = useState(false);
  const [mTime, setMTime] = useState([7, 30]);
  useEffect(() => { (async () => { setMorning(await store.get("morning", false)); setMTime(await store.get("morningTime", [7, 30])); })(); }, []);
  useEffect(() => { if (oshi) scheduleMorning(morning, BY.get(oshi), user, mTime).catch(() => {}); }, [morning, oshi, user.name, user.style, mTime[0], mTime[1]]);
  const pickTime = async t => { setMTime(t); await store.set("morningTime", t); if (!morning) { const ok = await scheduleMorning(true, oshi && BY.get(oshi), user, t).catch(() => false); setMorning(ok); await store.set("morning", ok); } };
  useEffect(() => {
    if (!CAN_NOTIFY) return;
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      const n = r.notification.request.content.data?.charNo;
      if (n && BY.get(n)) { setTalk(n); setScreen("chat"); }
    });
    return () => sub.remove();
  }, []);
  const toggleMorning = async () => {
    const next = !morning;
    const ok = await scheduleMorning(next, oshi && BY.get(oshi), user, mTime).catch(() => false);
    const v = next && ok; setMorning(v); await store.set("morning", v);
  };
  // いしけん！サイト（4コマ・図鑑・診断）をアプリの中で見る
  const [web, setWeb] = useState(null);
  const openWeb = (title, path, from = "home") => { if (!WebView) { Linking.openURL(SITE + path); return; } setWeb({ title, path, from }); setScreen("web"); };
  // Androidの「戻る」：ホーム以外の画面ではアプリを閉じずに前の画面へ戻る
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (screen === "home") return false;
      setScreen(screen === "web" ? (web?.from || "home") : "home"); return true;
    });
    return () => sub.remove();
  }, [screen, web]);
  if (!userId) return <SafeAreaView style={s.wrap} />;
  return (
    <SafeAreaView style={s.wrap}>
      <StatusBar style="dark" />
      {screen === "home" && <Home userId={userId} pass={pass} plans={plans} morning={morning} onMorning={toggleMorning} mTime={mTime} onTime={pickTime} oshi={oshi} status={status} user={user} onUser={saveUser} onTalk={n => { setTalk(n); setScreen("chat"); }} onPick={() => setScreen("pick")} onWeb={openWeb} />}
      {screen === "web" && web && <Web title={web.title} path={web.path} onBack={() => setScreen(web.from || "home")} />}
      {screen === "pick" && <Pick status={status} oshi={oshi} onBack={() => setScreen("home")} onChoose={choose} />}
      {screen === "chat" && talk && <Chat userId={userId} user={user} plans={plans} char={BY.get(talk)} status={status} setStatus={setStatus} onBack={() => setScreen("home")} onWeb={(title, path) => openWeb(title, path, "chat")} />}
    </SafeAreaView>
  );
}

// プランの案内。回数は /plans、値段はストアから。不安や期限であおらない
// 「何が増えるか」を表で見せる：話せる相手・会話の回数・キャラの声・仲良し度
function PlanCard({ pass, plans, status, onPick }) {
  const tier = status.tier || (status.pass ? "pass" : "free");
  const fp = plans?.free, pp = plans?.pass, sp = plans?.special;
  const n = (v, u) => (v == null ? "—" : v === 0 ? "なし" : `${v}${u}`);
  const rows = [
    ["話せる相手", "推し1人", "369人全員", "369人全員"],
    ["会話", n(fp?.chat, "回/日"), n(pp?.chat, "回/日"), n(sp?.chat, "回/日")],
    ["キャラの声", n(fp?.voice, "回/日"), n(pp?.voice, "回/日"), n(sp?.voice, "回/日")],
    ["仲良し度", "ふつう", pp?.bond > 1 ? `${pp.bond}倍` : "ふつう", sp?.bond ? `${sp.bond}倍の速さ` : "早く貯まる"],
  ];
  const cols = [["無料", C.sub, "free"], ["部員パス", C.pink, "pass"], ["特別部員", C.pri, "special"]];
  const Buy = ({ kind, label, ready, color }) => (
    <Pressable style={[s.btn, { backgroundColor: color }, (!ready || pass.busy) && { opacity: 0.5 }]} onPress={() => pass.buy(kind, tier)} disabled={!ready || pass.busy}>
      <Text style={s.btnTx}>{pass.busy ? "手続き中…" : ready ? label : "準備中…"}</Text>
    </Pressable>);
  return (
    <View style={s.card}>
      {tier === "free" ? (<>
        <Text style={s.planHead}>推しの声で、返事が届く</Text>
        <Text style={s.body}>部員になると、369人の誰とでも話せて、返事をキャラ本人の声で聞けます。毎日のおしゃべりが、ぐっと近くなります。</Text>
      </>) : (
        <Text style={s.planHead}>{tier === "special" ? "特別部員を利用中です" : "部員パスを利用中です"}</Text>
      )}
      <Text style={s.note}>仲良し度：同じ子と話すほど貯まり、レベルが上がると話し方がだんだん打ち解けていきます（最高Lv.10）。特別部員は{sp?.bond || 2}倍の速さで仲良くなれます。</Text>
      <View style={s.tbl}>
        <View style={s.tr}>
          <Text style={[s.th, s.tdL]} />
          {cols.map(([name, col, k]) => <Text key={k} style={[s.th, { color: col }, tier === k && s.tdNow]}>{name}{tier === k ? "\n(いま)" : ""}</Text>)}
        </View>
        <View style={s.tr}>
          <Text style={[s.td, s.tdL]}>月額</Text>
          <Text style={s.td}>0円</Text>
          <Text style={s.td}>{pass.price || "—"}</Text>
          <Text style={s.td}>{pass.priceSp || "—"}</Text>
        </View>
        {rows.map(r => (
          <View key={r[0]} style={s.tr}>
            <Text style={[s.td, s.tdL]}>{r[0]}</Text>
            {r.slice(1).map((v, i) => <Text key={i} style={[s.td, i > 0 && { fontWeight: "800", color: cols[i][1] }]}>{v}</Text>)}
          </View>))}
      </View>
      {pass.can && tier === "free" ? <Buy kind="pass" label={`部員になる${pass.price ? `（${pass.price}／月）` : ""}`} ready={pass.ready} color={C.pink} /> : null}
      {pass.can && pass.readySp && tier !== "special" ? <Buy kind="special" label={`${tier === "pass" ? "特別部員に切り替える" : "特別部員になる"}${pass.priceSp ? `（${pass.priceSp}／月）` : ""}`} ready={pass.readySp} color={C.pri} /> : null}
      {pass.msg ? <Text style={s.notice}>{pass.msg}</Text> : null}
      {pass.can ? (<>
        {tier !== "free" ? <Pressable onPress={() => Linking.openURL(MANAGE_URL)}><Text style={s.linkTx}>定期購入の確認・解約</Text></Pressable> : null}
        <Pressable onPress={pass.restore}><Text style={s.linkTx}>購入を復元する</Text></Pressable>
        {tier === "free" ? <Text style={s.note}>どちらも1か月ごとに自動で更新されます。解約は{Platform.OS === "ios" ? "App Store" : "Google Play"}の「定期購入」からいつでもできます。次の更新日の24時間前までに解約すると、次の月の料金はかかりません。18歳未満の方は、保護者の同意を得てから購入してください。</Text> : null}
      </>) : (
        <Text style={s.note}>{Platform.OS === "web" ? "部員パスは、スマホのアプリ版で購入できます。" : "部員パスはまもなく購入できるようになります。"}</Text>
      )}
      <Pressable style={[s.btn, s.btnGhost]} onPress={onPick}><Text style={[s.btnTx, { color: C.pri }]}>369人を見る</Text></Pressable>
    </View>
  );
}

// サイトをアプリ内で表示。サイト外のリンク（ストア・SNSなど）は外のブラウザで開く
function Web({ title, path, onBack }) {
  // サイト内でページを進んだときは、「戻る」でサイト内の前のページへ
  const ref = useRef(null); const canBack = useRef(false);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { if (canBack.current) { ref.current?.goBack(); return true; } return false; });
    return () => sub.remove();
  }, []);
  return (
    <View style={{ flex: 1 }}>
      <Header title={title} onBack={onBack} />
      <WebView ref={ref} source={{ uri: SITE + path }} style={{ flex: 1 }} startInLoadingState onNavigationStateChange={n => { canBack.current = n.canGoBack; }}
        onShouldStartLoadWithRequest={r => { if (r.isTopFrame === false || r.url.startsWith(SITE) || r.url === "about:blank") return true; Linking.openURL(r.url); return false; }} />
    </View>);
}

// トップ：サイトと同じく集合絵と、流れていく部員の顔
function Hero({ onWeb, onPick }) {
  const { width } = useWindowDimensions();
  const size = Math.min(width - 32, 420);
  const faces = useMemo(() => { const a = CHARS.slice(0, 24); return [...a, ...a]; }, []);
  const x = useRef(new Animated.Value(0)).current;
  const step = 64, total = 24 * step;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(x, { toValue: -total, duration: 40000, easing: Easing.linear, useNativeDriver: true }));
    loop.start(); return () => loop.stop();
  }, []);
  return (
    <View style={s.hero}>
      <View style={[s.blob, { backgroundColor: C.lav, top: -30, left: -40 }]} />
      <View style={[s.blob, { backgroundColor: C.rose, top: 40, right: -50 }]} />
      <View style={[s.blob, { backgroundColor: C.aqua, bottom: -30, left: 30 }]} />
      <Image source={{ uri: `${SITE}img/logo.webp` }} style={{ width: size, height: size / 3, alignSelf: "center" }} resizeMode="contain" accessibilityLabel="いしけん！〜天然石研究部〜" />
      <Image source={{ uri: `${SITE}img/group.webp` }} style={{ width: size, height: size, alignSelf: "center", marginTop: 6 }} resizeMode="contain" accessibilityLabel="いしけん！主要メンバーの集合絵" />
      <View style={s.marq}>
        <Animated.View style={{ flexDirection: "row", transform: [{ translateX: x }] }}>
          {faces.map((c, i) => <Image key={i} source={{ uri: face(c) }} style={[s.marqFace, { borderColor: colorOf(c) }]} />)}
        </Animated.View>
      </View>
      <Text style={s.heroSub}><Text style={s.heroNum}>369</Text>人の部員が、あなたの推しを待っています</Text>
      <View style={s.heroRow}>
        <Pressable style={[s.btn, s.heroBtn, { backgroundColor: C.pink }]} onPress={() => onWeb("推し診断", "#/quiz")}><Text style={s.btnTx}>3分で推し診断 ›</Text></Pressable>
        <Pressable style={[s.btn, s.heroBtn, s.btnGhost, { backgroundColor: "#fff" }]} onPress={onPick}><Text style={[s.btnTx, { color: C.pri }]}>369人を見る</Text></Pressable>
      </View>
    </View>);
}

// 今日の誕生日の子(サイトと同じ)
function Today({ onTalk, onWeb, oshi, status }) {
  const d = new Date(); const key = `${d.getMonth() + 1}月${d.getDate()}日`;
  const list = CHARS.filter(c => c.date === key);
  const c = list[0] || CHARS[(d.getDate() * 7 + d.getMonth()) % CHARS.length];
  // 無料の人は推し1人とだけ話せる(最初に話した子が推しになるので、推し未設定ならプロフィールへ)
  const canTalk = status.pass || oshi === c.n;
  return (
    <View style={[s.card, { flexDirection: "row", alignItems: "center", gap: 14 }]}>
      <Pressable onPress={() => onWeb(c.name, `#/girl/${c.n}`)}><Image source={{ uri: face(c) }} style={[s.todayFace, { borderColor: colorOf(c) }]} /></Pressable>
      <View style={{ flex: 1 }}>
        <Text style={s.todayTag}>{list.length ? "今日の誕生日の子" : "今日の部員"}</Text>
        <Text style={s.todayName}>{c.name}</Text>
        <Text style={[s.stone, { textAlign: "left" }]}>{c.stone}</Text>
        {list.length > 1 ? <Text style={[s.note, { textAlign: "left", marginTop: 0 }]}>今日はほかに {list.slice(1).map(x => x.name).join("・")} も誕生日</Text> : null}
        <Pressable style={[s.btn, { paddingVertical: 10, backgroundColor: canTalk ? C.pink : C.pri }]} onPress={() => canTalk ? onTalk(c.n) : onWeb(c.name, `#/girl/${c.n}`)}>
          <Text style={[s.btnTx, { fontSize: 14 }]}>{canTalk ? `${c.name}と話す` : `${c.name}のプロフィール`}</Text>
        </Pressable>
      </View>
    </View>);
}

function Header({ title, onBack }) {
  return (
    <View style={s.header}>
      {onBack ? <Pressable onPress={onBack} style={s.backBtn} hitSlop={10} accessibilityRole="button" accessibilityLabel="もどる"><Text style={s.back}>‹ もどる</Text></Pressable> : <View style={s.backBtn} />}
      <Text style={s.title} numberOfLines={1}>{title}</Text>
      <View style={s.backBtn} />
    </View>
  );
}

// ふわっと上下にゆれる(推しの絵を少しだけ動かす)
function Float({ children }) {
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(y, { toValue: -6, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(y, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start(); return () => loop.stop();
  }, []);
  return <Animated.View style={{ transform: [{ translateY: y }] }}>{children}</Animated.View>;
}

function Home({ userId, pass, plans, morning, onMorning, mTime, onTime, oshi, status, user, onUser, onTalk, onPick, onWeb }) {
  const c = oshi && BY.get(oshi);
  const { width } = useWindowDimensions();
  const fw = Math.min(width - 72, 340);
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Hero onWeb={onWeb} onPick={onPick} />
      <Today onTalk={onTalk} onWeb={onWeb} oshi={oshi} status={status} />
      {c ? (
        <View style={[s.card, { padding: 0, overflow: "hidden" }]}>
          <View style={[s.oshiBand, { backgroundColor: colorOf(c) }]}>
            <View style={[s.blob, { backgroundColor: "#fff", opacity: 0.25, width: 160, height: 160, top: -50, right: -40 }]} />
            <View style={[s.blob, { backgroundColor: "#fff", opacity: 0.18, width: 120, height: 120, bottom: -60, left: -30 }]} />
            <Text style={s.oshiTag}>♡ あなたの推し</Text>
          </View>
          <View style={{ alignItems: "center", marginTop: -70, paddingHorizontal: 18, paddingBottom: 18 }}>
            <Float><Pressable onPress={() => onWeb(c.name, `#/girl/${c.n}`)}><Image source={{ uri: face(c) }} style={[s.bigFace, { width: fw, height: fw * 1.2, borderColor: "#fff", borderWidth: 4 }]} /></Pressable></Float>
            <Text style={s.name}>{c.name}</Text>
            <Text style={s.stone}>{c.stone}の子</Text>
            <View style={s.bubble}><Text style={s.bubbleTx}>おかえり、{callOf(user)}！今日はどんな一日だった？</Text></View>
            <Pressable style={[s.btn, { backgroundColor: C.pink, alignSelf: "stretch" }]} onPress={() => onTalk(c.n)}><Text style={s.btnTx}>{c.name}と話す</Text></Pressable>
            <Text style={s.left}>今日の残り {status.left} / {status.limit} 回</Text>
          </View>
        </View>
      ) : (
        <View style={s.card}>
          <Text style={s.kicker}>まずは推しを決めよう</Text>
          <Text style={s.body}>最初に選んだ子と、{plans ? `毎日${plans.free.chat}回まで` : "毎日"}無料で文字のおしゃべりができます。</Text>
          <Pressable style={s.btn} onPress={onPick}><Text style={s.btnTx}>推しを選ぶ</Text></Pressable>
        </View>
      )}
      <View style={s.card}>
        <Text style={s.secTag}>✦ いしけん！の世界</Text>
        <Text style={[s.body, { textAlign: "center" }]}>部室の毎日は4コマで。369人のこと、もっと知ってね。</Text>
        <View style={s.tiles}>
          {[
            ["4コマを読む", "部室の毎日", `${SITE}img/4koma/001.webp`, C.rose, () => onWeb("4コマ", "#/manga")],
            c ? [`${c.name}のこと`, "プロフィール", face(c), C.lav, () => onWeb(c.name, `#/girl/${c.n}`)]
              : ["推し診断", "3分でわかる", `${SITE}img/group.webp`, C.lav, () => onWeb("推し診断", "#/quiz")],
            ["369人の図鑑", "全員に会える", "grid", C.aqua, () => onWeb("369人の図鑑", "#/girls")],
            c ? ["推し診断", "3分でわかる", `${SITE}img/group.webp`, "#FBEFD9", () => onWeb("推し診断", "#/quiz")]
              : ["石から探す", "色・願い事から", "grid", "#FBEFD9", () => onWeb("石から探す", "#/stones")],
          ].map(([t1, t2, img, bg, go]) => (
            <Pressable key={t1} onPress={go} style={[s.tile, { backgroundColor: bg }]} accessibilityRole="button" accessibilityLabel={t1}>
              {img === "grid"
                ? <View style={[s.tileImg, { flexDirection: "row", flexWrap: "wrap" }]}>{[7, 41, 88, 150].map(n => <Image key={n} source={{ uri: `${SITE}img/bust/${n}.webp` }} style={{ width: "50%", height: "50%" }} resizeMode="cover" />)}</View>
                : <Image source={{ uri: img }} style={s.tileImg} resizeMode="cover" />}
              <View style={{ padding: 10 }}>
                <Text style={s.tileT}>{t1} ›</Text>
                <Text style={s.tileS}>{t2}</Text>
              </View>
            </Pressable>))}
        </View>
      </View>
      <View style={s.card}>
        <Text style={s.kicker}>あなたの呼ばれ方</Text>
        <TextInput value={user.name} onChangeText={t => onUser({ ...user, name: t.slice(0, 12) })} placeholder="呼び名（例：あっきー）" style={s.nameInput} placeholderTextColor={C.sub} maxLength={12} />
        <View style={s.chips}>{STYLES.map(([k, label]) => (
          <Pressable key={k} onPress={() => onUser({ ...user, style: k })} style={[s.chip, user.style === k && s.chipOn]} accessibilityState={{ selected: user.style === k }}>
            <Text style={[s.chipTx, user.style === k && { color: "#fff" }]}>{label}</Text>
          </Pressable>))}</View>
        <Text style={s.left}>部員から「{callOf(user)}」と呼ばれます</Text>
      </View>
      {CAN_NOTIFY && c ? (
        <View style={s.card}>
          <Text style={s.kicker}>{c.name}からのあいさつ</Text>
          <Text style={s.body}>毎日 {hm(mTime)} に、{c.name}から声かけが届きます。</Text>
          <TimeChooser value={mTime} onChange={onTime} />
          <Pressable onPress={onMorning} style={[s.btn, morning ? s.btnGhost : { backgroundColor: C.pink }]} accessibilityRole="switch" accessibilityState={{ checked: morning }}>
            <Text style={[s.btnTx, morning && { color: C.pri }]}>{morning ? "受け取っています（押すと止める）" : "受け取る"}</Text>
          </Pressable>
        </View>) : null}
      <PlanCard pass={pass} plans={plans} status={status} onPick={onPick} />
      <View style={s.card}>
        <Text style={s.kicker}>推しのグッズ・ブレスレット</Text>
        <Pressable style={[s.btn, { backgroundColor: "#06C755" }]} onPress={() => Linking.openURL(LINE_URL)}><Text style={s.btnTx}>推しの石でブレスレットを相談（LINE）</Text></Pressable>
        <Pressable style={[s.btn, s.btnGhost]} onPress={() => Linking.openURL(SITE)}><Text style={[s.btnTx, { color: C.pri }]}>いしけん！公式サイト</Text></Pressable>
      </View>
      <Text style={s.note}>登場人物はすべて架空の人物で、会話はAIが演じています。</Text>
      <View style={s.legal}>
        {[["プライバシーポリシー", "privacy"], ["利用規約", "terms"], ["特定商取引法に基づく表記", "tokushoho"]].map(([t, f]) => (
          <Pressable key={f} onPress={() => Linking.openURL(`${SITE}talk/${f}.html`)} accessibilityRole="link"><Text style={s.legalTx}>{t}</Text></Pressable>))}
      </View>
      <Text style={s.idTx}>お問い合わせ用の番号：{userId ? userId.slice(-8) : "—"}</Text>
    </ScrollView>
  );
}

// 時刻は、よく使う時刻のボタンから選ぶ。細かく決めたいときは「ほかの時刻」で時・分を ▲▼ で合わせて「決定」
function TimeChooser({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [h, setH] = useState(value[0]); const [m, setM] = useState(value[1]);
  const same = t => t[0] === value[0] && t[1] === value[1];
  const custom = !TIMES.some(same);
  const Step = ({ label, onUp, onDown, text }) => (
    <View style={s.stepCol}>
      <Pressable onPress={onUp} style={s.stepBtn} accessibilityLabel={`${label}を増やす`}><Text style={s.stepTx}>▲</Text></Pressable>
      <Text style={s.stepVal}>{text}</Text>
      <Pressable onPress={onDown} style={s.stepBtn} accessibilityLabel={`${label}を減らす`}><Text style={s.stepTx}>▼</Text></Pressable>
    </View>);
  return (
    <View>
      <View style={s.chips}>
        {TIMES.map(t => (
          <Pressable key={hm(t)} onPress={() => { setOpen(false); onChange(t); }} style={[s.timeChip, same(t) && s.chipOn]} accessibilityState={{ selected: same(t) }}>
            <Text style={[s.timeTx, same(t) && { color: "#fff" }]}>{hm(t)}</Text>
          </Pressable>))}
        <Pressable onPress={() => { setH(value[0]); setM(value[1] - (value[1] % 5)); setOpen(!open); }} style={[s.timeChip, custom && s.chipOn]}>
          <Text style={[s.timeTx, custom && { color: "#fff" }]}>{custom ? hm(value) : "ほかの時刻"}</Text>
        </Pressable>
      </View>
      {open ? (
        <View style={s.stepBox}>
          <View style={s.stepRow}>
            <Step label="時" text={`${h}時`} onUp={() => setH((h + 1) % 24)} onDown={() => setH((h + 23) % 24)} />
            <Step label="分" text={`${String(m).padStart(2, "0")}分`} onUp={() => setM((m + 5) % 60)} onDown={() => setM((m + 55) % 60)} />
          </View>
          <Pressable style={s.btn} onPress={() => { setOpen(false); onChange([h, m]); }}><Text style={s.btnTx}>{h}:{String(m).padStart(2, "0")} に決定</Text></Pressable>
        </View>) : null}
    </View>
  );
}

function Pick({ status, oshi, onBack, onChoose }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => CHARS.filter(c => !q || c.name.includes(q) || c.stone.includes(q)), [q]);
  return (
    <View style={{ flex: 1 }}>
      <Header title="369人から選ぶ" onBack={onBack} />
      <TextInput value={q} onChangeText={setQ} placeholder="名前や石で探す（例：水晶）" style={s.search} placeholderTextColor={C.sub} />
      {!status.pass && oshi ? <Text style={s.notice}>無料で話せるのは推しの子だけです。ほかの子とは部員パスで話せます。</Text> : null}
      <FlatList data={list} numColumns={3} keyExtractor={c => String(c.n)} contentContainerStyle={{ padding: 8 }}
        renderItem={({ item: c }) => {
          const locked = !status.pass && oshi && oshi !== c.n;
          return (
            <Pressable style={[s.cell, locked && { opacity: 0.45 }]} onPress={() => !locked && onChoose(c.n)} accessibilityLabel={`${c.name}、${c.stone}`}>
              <Image source={{ uri: face(c) }} style={[s.cellFace, { borderColor: colorOf(c) }]} />
              <Text style={s.cellName}>{c.name}</Text>
              <Text style={s.cellStone} numberOfLines={1}>{c.stone}</Text>
            </Pressable>
          );
        }} />
    </View>
  );
}

// 声で入力（Safari などブラウザの音声認識。使えない環境ではボタンを出さない）
const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
function useVoiceInput(onText) {
  const [on, setOn] = useState(false);
  const ref = useRef(null);
  const start = () => {
    if (!SR || on) return;
    try {
      const r = new SR(); r.lang = "ja-JP"; r.interimResults = false; r.continuous = false;
      r.onresult = e => { const t = Array.from(e.results).map(x => x[0].transcript).join(""); if (t) onText(t); };
      r.onend = () => setOn(false); r.onerror = () => setOn(false);
      ref.current = r; r.start(); setOn(true);
    } catch { setOn(false); }
  };
  const stop = () => { try { ref.current && ref.current.stop(); } catch {} setOn(false); };
  return { can: !!SR, on, start, stop };
}

// キャラの声（部員パス・特別部員の特典。無料は声なし）。Web版・iPhone・Androidとも expo-audio で再生
// 声は同時に1つだけ。返事が来たら自動で流し、🔈は「もう一度聞く」（鳴っている間に押すと止まる）
let audioModeSet = false;
function useSpeaker(userId, charNo, setInfo) {
  const [playing, setPlaying] = useState(-1);
  const player = useRef(null);
  const playingRef = useRef(-1);
  const token = useRef(0);
  const shown = useRef("");
  const mark = i => { playingRef.current = i; setPlaying(i); };
  const stopNow = () => { token.current++; try { player.current && player.current.remove(); } catch {} player.current = null; mark(-1); };
  useEffect(() => stopNow, []);
  const say = msg => { if (shown.current !== msg) { shown.current = msg; setInfo(msg); } };
  const speak = async (i, text, auto = false) => {
    if (!API_URL) return;
    const wasMe = playingRef.current === i;
    stopNow();
    if (wasMe && !auto) return;          // 鳴っている声をもう一度押したら止めるだけ
    const my = ++token.current;
    mark(i);
    try {
      if (!audioModeSet) { audioModeSet = true; try { await setAudioModeAsync({ playsInSilentMode: true }); } catch {} }
      const r = await api("/tts", { userId, charNo, text, as: "url" });
      if (my !== token.current) return;  // 待っている間に別の声が始まった・止められた
      if (!r.url) {
        mark(-1);
        if (r.error === "pass_required") say("キャラの声は部員パスの特典です。文字ではこのまま話せます。");
        else if (r.error === "tts_limit") say("今日の声はここまで。また明日聞いてね！");
        else if (r.error === "tts_resting" || r.error === "tts_not_ready") say("いまは声がお休み中です。文字ではそのまま話せます。");
        else if (!auto) setInfo("声をうまく出せませんでした。少し待ってからもう一度押してください。");
        return;
      }
      const p = createAudioPlayer(API_URL + r.url);
      if (my !== token.current) { try { p.remove(); } catch {} return; }
      player.current = p;
      p.addListener("playbackStatusUpdate", st => { if (st.didJustFinish && my === token.current) stopNow(); });
      p.play();
    } catch { if (my === token.current) mark(-1); }
  };
  return { can: !!API_URL, playing, speak, stop: stopNow };
}

function Chat({ userId, user, plans, char: c, status, setStatus, onBack, onWeb }) {
  const [bond, setBond] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState("");
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const key = `talk:${c.n}`;
  const speaker = useSpeaker(userId, c.n, setInfo);
  const voice = useVoiceInput(t => setText(prev => (prev ? prev + " " : "") + t));

  useEffect(() => { if (API_URL) api(`/status?userId=${userId}&charNo=${c.n}`).then(r => { if (r.bond) setBond(r.bond); }).catch(() => {}); }, [c.n]);
  useEffect(() => { (async () => setMsgs(await store.get(key, [{ role: "assistant", content: `${c.name}です。来てくれてありがとう！` }])))(); }, [c.n]);
  useEffect(() => { store.set(key, msgs.slice(-60)); setTimeout(() => listRef.current?.scrollToEnd?.({ animated: true }), 50); }, [msgs]);
  // キーボード対策：Android(全画面表示)では画面が縮まないので、キーボードの高さ分だけ下を空けて入力欄をすぐ上に出す。
  // 端末側で画面が縮んだ場合は、その分を差し引いて二重に空けない。最新の吹き出しが見えるよう下まで送る
  const [kb, setKb] = useState(0);
  const full = useRef(0); const [cur, setCur] = useState(0);
  useEffect(() => {
    const showEv = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEv = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(showEv, e => { setKb(e?.endCoordinates?.height || 0); setTimeout(() => listRef.current?.scrollToEnd?.({ animated: true }), 80); });
    const b = Keyboard.addListener(hideEv, () => setKb(0));
    return () => { a.remove(); b.remove(); };
  }, []);
  const onLay = e => { const h = e.nativeEvent.layout.height; if (!kb || !full.current) full.current = Math.max(full.current, h); setCur(h); };
  const shrunk = full.current && cur ? Math.max(0, full.current - cur) : 0;
  // Android は画面ごと上へずらす設定(app.json の softwareKeyboardLayoutMode: "pan")で入力欄を見せるので、ここでは空けない
  const padBottom = Platform.OS === "ios" ? Math.max(0, kb - shrunk) : 0;

  const go = async () => {
    const t = text.replace(/\s+/g, " ").trim(); if (!t || busy) return;
    inputRef.current?.clear?.();
    const next = [...msgs, { role: "user", content: t }];
    setMsgs(next); setText(""); setBusy(true); setInfo("");
    try {
      const r = await send(userId, c.n, next, user);
      if (r.ok) { setMsgs([...next, { role: "assistant", content: r.reply }]); if (r.status) { setStatus(r.status); if (r.status.bond) setBond(r.status.bond); if (r.status.bondUp) setInfo(`${c.name}との仲良し度がレベル${r.status.bond.lv}になりました！`); } if (r.status?.pass) speaker.speak(next.length, r.reply, true); }
      else if (r.error === "limit") setInfo(status.pass ? "今日はここまで。また明日話そうね！" : `今日はここまで。また明日話そうね！${plans ? `（部員パスなら1日${plans.pass.chat}回）` : ""}`);
      else if (r.error === "pass_required") setInfo("無料で話せるのは推しの子だけです。部員パスで誰とでも話せます。");
      else setInfo("うまく届きませんでした。少し待ってからもう一度送ってください。");
    } catch { setInfo("通信できませんでした。電波のよい所でもう一度送ってください。"); }
    setBusy(false);
  };
  const report = async m => {
    if (API_URL) { try { await api("/report", { userId, charNo: c.n, text: m.content }); } catch {} }
    setInfo("報告を受け付けました。内容を確認します。");
  };

  return (
    <View style={{ flex: 1, paddingBottom: padBottom }} onLayout={onLay}>
      <Header title={c.name} onBack={() => { speaker.stop(); onBack(); }} />
      <Pressable onPress={() => { speaker.stop(); onWeb(c.name, `#/girl/${c.n}`); }} accessibilityRole="link"><Text style={s.linkTx}>{c.name}のプロフィールと4コマを見る</Text></Pressable>
      <Text style={s.aiNote}>今日の残り {status.left}/{status.limit} 回{status.pass && status.voiceLimit ? ` · 声 ${status.voiceLeft}/${status.voiceLimit}` : ""}{bond ? ` · 仲良し度 Lv.${bond.lv}` : ""}</Text>
      <FlatList ref={listRef} data={msgs} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 12 }}
        renderItem={({ item: m, index: i }) => m.role === "user"
          ? <View style={[s.bubble, s.me]}><Text style={s.meTx}>{m.content}</Text></View>
          : <Pressable onLongPress={() => report(m)} style={s.row}>
              <Image source={{ uri: face(c) }} style={s.avatar} />
              <View style={[s.bubble, s.her, { borderColor: colorOf(c) }]}><Text style={s.herTx}>{m.content}</Text></View>
              {speaker.can ? <Pressable onPress={() => speaker.speak(i, m.content)} style={s.spk} accessibilityLabel={speaker.playing === i ? "声を止める" : `${c.name}の声で聞く`}><Text style={s.spkTx}>{speaker.playing === i ? "■" : "🔈"}</Text></Pressable> : null}
            </Pressable>} />
      {busy ? <Text style={s.typing}>{c.name}が入力中…</Text> : null}
      {info ? <Text style={s.notice}>{info}</Text> : null}
      <View style={s.inputRow}>
        {voice.can ? <Pressable onPress={voice.on ? voice.stop : voice.start} style={[s.micBtn, voice.on && { backgroundColor: C.pink }]} accessibilityLabel={voice.on ? "声の入力を止める" : "声で入力する"}><Text style={[s.micTx, voice.on && { color: "#fff" }]}>{voice.on ? "■" : "🎤"}</Text></Pressable> : null}
        <TextInput ref={inputRef} value={text} onChangeText={t => setText(t.replace(/\n/g, ""))} placeholder={voice.on ? "聞いています…" : "メッセージ"} style={s.input} maxLength={400} multiline returnKeyType="send" onFocus={() => setTimeout(() => listRef.current?.scrollToEnd?.({ animated: true }), 300)} submitBehavior="submit" onSubmitEditing={go} placeholderTextColor={C.sub} />
        <Pressable style={[s.sendBtn, (!text.trim() || busy) && { opacity: 0.4 }]} onPress={go} accessibilityLabel="送る"><Text style={s.btnTx}>送る</Text></Pressable>
      </View>
      <Text style={s.noteSmall}>気になる返事は長押しで報告できます</Text>
    </View>
  );
}

const s = StyleSheet.create({
  spk: { alignSelf: "flex-end", marginLeft: 6, width: 32, height: 32, borderRadius: 16, backgroundColor: "#fff", borderWidth: 1, borderColor: "#e5dcef", alignItems: "center", justifyContent: "center" },
  spkTx: { fontSize: 15 },
  wrap: { flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === "android" ? (RNStatusBar.currentHeight || 24) : 0 },
  pad: { padding: 16, paddingBottom: 40 },
  logo: { fontSize: 36, fontWeight: "900", color: C.pri, textAlign: "center", marginTop: 8, letterSpacing: 2 },
  logoSub: { textAlign: "center", color: C.gold, fontWeight: "800", letterSpacing: 2 },
  hero: { marginHorizontal: -16, marginTop: -16, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 18, overflow: "hidden", backgroundColor: "#F6F0FF" },
  blob: { position: "absolute", width: 220, height: 220, borderRadius: 110, opacity: 0.7 },
  marq: { height: 64, overflow: "hidden", marginTop: 10 },
  marqFace: { width: 56, height: 56, borderRadius: 28, marginRight: 8, borderWidth: 2, backgroundColor: "#fff" },
  heroSub: { textAlign: "center", color: C.ink, fontWeight: "700", marginTop: 8 },
  heroNum: { color: C.pink, fontSize: 22, fontWeight: "900" },
  heroRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  heroBtn: { flex: 1, paddingVertical: 12 },
  todayFace: { width: 120, height: 120, borderRadius: 60, borderWidth: 3, backgroundColor: "#fff" },
  todayTag: { alignSelf: "flex-start", backgroundColor: C.rose, color: C.pink, fontWeight: "800", fontSize: 12, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, overflow: "hidden" },
  todayName: { fontSize: 22, fontWeight: "900", color: C.ink, marginTop: 4 },
  lead: { textAlign: "center", color: C.sub, marginBottom: 12 },
  card: { backgroundColor: C.card, borderRadius: 22, padding: 18, marginTop: 14, borderWidth: 1, borderColor: "rgba(197,164,109,0.45)", alignItems: "stretch", shadowColor: "#7860BE", shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  bigFace: { width: 180, height: 216, borderRadius: 18, alignSelf: "center", backgroundColor: "#eee" },
  planHead: { color: C.ink, fontWeight: "800", fontSize: 19, textAlign: "center", marginTop: 4 },
  tbl: { borderWidth: 1, borderColor: C.line, borderRadius: 12, marginTop: 8, overflow: "hidden" },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderColor: C.line },
  th: { flex: 1, textAlign: "center", paddingVertical: 8, fontWeight: "800", fontSize: 13 },
  td: { flex: 1, textAlign: "center", paddingVertical: 8, fontSize: 12, color: C.ink },
  tdL: { flex: 0.9, color: C.sub, fontWeight: "700" },
  tdNow: { backgroundColor: C.bg },
  oshiBand: { height: 120, alignItems: "flex-start", padding: 14, overflow: "hidden" },
  oshiTag: { color: "#fff", fontWeight: "800", fontSize: 15, backgroundColor: "rgba(255,255,255,0.25)", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, overflow: "hidden" },
  bubble: { backgroundColor: C.bg, borderColor: C.line, borderWidth: 1, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 14, marginTop: 10, alignSelf: "stretch" },
  bubbleTx: { color: C.ink, fontSize: 15, lineHeight: 22, textAlign: "center" },
  secTag: { alignSelf: "center", color: C.pri, fontWeight: "800", fontSize: 17, backgroundColor: C.lav, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 999, overflow: "hidden" },
  tiles: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", marginTop: 12, rowGap: 12 },
  tile: { width: "48%", borderRadius: 16, overflow: "hidden" },
  tileImg: { width: "100%", aspectRatio: 1, backgroundColor: "#fff" },
  tileT: { color: C.ink, fontWeight: "800", fontSize: 15 },
  tileS: { color: C.sub, fontSize: 12, marginTop: 2 },
  kicker: { color: C.sub, fontWeight: "700", marginTop: 10, textAlign: "center" },
  name: { fontSize: 32, fontWeight: "800", color: C.ink, textAlign: "center" },
  stone: { color: "#6b5aa0", fontWeight: "700", textAlign: "center", marginBottom: 6 },
  body: { color: C.ink, textAlign: "center", marginVertical: 8 },
  btn: { backgroundColor: C.pri, borderRadius: 999, paddingVertical: 14, paddingHorizontal: 16, marginTop: 10, alignItems: "center" },
  btnGhost: { backgroundColor: "transparent", borderWidth: 2, borderColor: C.pri },
  btnTx: { color: "#fff", fontWeight: "800", fontSize: 16 },
  left: { textAlign: "center", color: C.sub, marginTop: 8 },
  note: { color: C.sub, fontSize: 12, textAlign: "center", marginTop: 10 },
  linkTx: { color: C.pri, fontSize: 13, textAlign: "center", textDecorationLine: "underline", marginTop: 10 },
  legal: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 14, marginTop: 18 },
  legalTx: { color: C.pri, fontSize: 12, textDecorationLine: "underline" },
  idTx: { color: C.sub, fontSize: 11, textAlign: "center", marginTop: 8 },
  noteSmall: { color: C.sub, fontSize: 11, textAlign: "center", paddingBottom: 6 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line, backgroundColor: C.card },
  backBtn: { minWidth: 92, height: 48, alignItems: "center", justifyContent: "center", flexDirection: "row" },
  back: { fontSize: 17, fontWeight: "800", color: C.pri, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: "#F1EBFD", overflow: "hidden" },
  title: { flex: 1, textAlign: "center", fontSize: 18, fontWeight: "800", color: C.ink },
  search: { margin: 12, marginBottom: 4, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, height: 46, fontSize: 16, color: C.ink },
  notice: { marginHorizontal: 12, marginVertical: 6, padding: 10, borderRadius: 12, backgroundColor: "#F4EDFF", color: C.ink, fontSize: 13 },
  cell: { flex: 1 / 3, alignItems: "center", padding: 6 },
  cellFace: { width: 92, height: 92, borderRadius: 46, borderWidth: 3, backgroundColor: "#eee" },
  cellName: { marginTop: 4, fontWeight: "800", color: C.ink },
  cellStone: { fontSize: 11, color: C.sub, maxWidth: 100 },
  aiNote: { textAlign: "center", fontSize: 12, color: C.sub, paddingVertical: 6, backgroundColor: "#F4EDFF" },
  row: { flexDirection: "row", alignItems: "flex-end", marginVertical: 4 },
  avatar: { width: 36, height: 36, borderRadius: 18, marginRight: 6, backgroundColor: "#eee" },
  bubble: { maxWidth: "78%", paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18 },
  her: { backgroundColor: C.card, borderWidth: 1.5, borderBottomLeftRadius: 4 },
  me: { alignSelf: "flex-end", backgroundColor: C.pri, borderBottomRightRadius: 4, marginVertical: 4 },
  herTx: { color: C.ink, fontSize: 15, lineHeight: 22 },
  meTx: { color: "#fff", fontSize: 15, lineHeight: 22 },
  typing: { marginLeft: 16, color: C.sub, fontSize: 12 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", padding: 8, gap: 8, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.card },
  timeChip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: "#fff", minWidth: 64, alignItems: "center" },
  timeTx: { fontSize: 16, color: C.ink, fontWeight: "600" },
  stepBox: { marginTop: 10, padding: 12, borderRadius: 14, backgroundColor: C.bg },
  stepRow: { flexDirection: "row", justifyContent: "center", gap: 28 },
  stepCol: { alignItems: "center" },
  stepBtn: { width: 64, height: 48, borderRadius: 12, backgroundColor: "#fff", borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  stepTx: { fontSize: 20, color: C.pri },
  stepVal: { fontSize: 28, fontWeight: "700", color: C.ink, marginVertical: 6 },
  input: { flex: 1, minHeight: 44, maxHeight: 120, textAlignVertical: "center", borderRadius: 22, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, color: C.ink },
  nameInput: { marginTop: 10, backgroundColor: C.bg, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, height: 46, fontSize: 16, color: C.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10, justifyContent: "center" },
  chip: { paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderRadius: 999, borderWidth: 1.5, borderColor: C.pri },
  chipOn: { backgroundColor: C.pri },
  chipTx: { color: C.pri, fontWeight: "800" },
  micBtn: { width: 44, minHeight: 44, borderRadius: 22, borderWidth: 1.5, borderColor: C.pri, alignItems: "center", justifyContent: "center" },
  micTx: { fontSize: 18, color: C.pri },
  sendBtn: { backgroundColor: C.pink, borderRadius: 22, paddingHorizontal: 18, justifyContent: "center", minHeight: 44 }
});
