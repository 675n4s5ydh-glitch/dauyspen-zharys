const socket = io();
const $ = id => document.getElementById(id);
const show = id => $(id).classList.remove("hidden");
const hide = id => $(id).classList.add("hidden");
let mode = null, roomCode = null, audioCtx = null, analyser = null, stream = null, voiceLoop = null;

function baseUrl() { return location.origin + location.pathname; }
function enterHost(code) {
  mode = "host"; roomCode = code; hide("home"); hide("player"); show("host");
  $("roomCode").textContent = code;
  const url = baseUrl() + "?join=" + code;
  $("joinUrl").textContent = url;
  $("qrcode").innerHTML = "";
  if (window.QRCode) new QRCode($("qrcode"), {text:url,width:190,height:190,colorDark:"#07142a",colorLight:"#ffffff"});
  else $("qrcode").textContent = "QR кітапханасы жүктелмеді";
}
function connectHost(code, cb) {
  socket.emit("host:join", {code}, result => {
    if (!result.ok) return alert(result.error || "Қосылу мүмкін болмады");
    enterHost(result.code); cb && cb();
  });
}
$("createBtn").onclick = () => socket.emit("host:create", {}, r => { if (r.ok) enterHost(r.code); });
$("hostJoinBtn").onclick = () => connectHost($("hostCode").value.trim());
$("startBtn").onclick = () => socket.emit("host:start", {code:roomCode}, r => { if (!r.ok) alert(r.error || "Қате"); });
$("resetBtn").onclick = () => socket.emit("host:reset", {code:roomCode});

function render(state) {
  if (mode !== "host" || state.code !== roomCode) return;
  $("playerCount").textContent = state.players.length;
  $("hostStatus").textContent = state.status === "lobby" ? "Қатысушылар күтілуде…" : state.status === "racing" ? "🔥 ЖАРЫС ЖҮРІП ЖАТЫР!" : "🏁 ЖАРЫС АЯҚТАЛДЫ!";
  $("startBtn").disabled = state.status === "racing" || !state.players.length;
  $("startBtn").style.opacity = $("startBtn").disabled ? ".45" : "1";
  const track = $("track"); track.innerHTML = '<div class="finish">МӘРЕ 🏁</div>';
  if (!state.players.length) track.innerHTML += '<div class="empty">Ойыншылар QR-кодпен қосылғанда осында көрінеді</div>';
  state.players.forEach(p => {
    const row = document.createElement("div"); row.className = "racer";
    row.innerHTML = `<span class="car">🏎️</span><span class="racername"></span><div class="progress"></div>`;
    row.querySelector(".racername").textContent = p.name + " · " + p.car;
    row.style.marginLeft = Math.min(75, p.position / 1000 * 75) + "%";
    row.querySelector(".car").style.filter = `drop-shadow(0 0 7px ${p.color})`;
    row.title = `Дауыс: ${p.volume}%`;
    track.appendChild(row);
  });
  if (state.winner) { show("winner"); $("winner").textContent = `🏆 ЖЕҢІМПАЗ: ${state.winner.name} — ${state.winner.car}`; }
  else hide("winner");
}
socket.on("state", render);

const params = new URLSearchParams(location.search);
if (params.get("join")) {
  roomCode = params.get("join").toUpperCase(); hide("home"); show("player");
}

$("joinBtn").onclick = () => {
  const code = roomCode || params.get("join") || prompt("Бөлме кодын енгізіңіз");
  if (!code) return;
  socket.emit("player:join", {code, name:$("playerName").value, car:$("carName").value}, r => {
    if (!r.ok) { $("joinError").textContent = r.error; return; }
    roomCode = code.toUpperCase(); mode = "player"; hide("joinBtn"); show("voiceArea");
    $("playerStatus").textContent = "Сіз жарысқа қосылдыңыз. Стартты күтіңіз!";
  });
};

socket.on("state", state => {
  if (mode !== "player" || state.code !== roomCode) return;
  if (state.status === "racing") $("playerStatus").textContent = "🔥 АЙҚАЙЛАҢЫЗ! КӨЛІГІҢІЗДІ ЖҮРГІЗІҢІЗ!";
  else if (state.status === "finished") $("playerStatus").textContent = state.winner ? "🏁 Жеңімпаз: " + state.winner.name : "Жарыс аяқталды";
  else $("playerStatus").textContent = "Жарыс басталғанша күтіңіз";
});

$("micBtn").onclick = async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio:true});
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createMediaStreamSource(stream);
    analyser = audioCtx.createAnalyser(); analyser.fftSize = 1024; source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    $("micBtn").textContent = "🎙️ МИКРОФОН ҚОСУЛЫ";
    $("micBtn").disabled = true;
    voiceLoop = setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const x of data) { const n = (x - 128) / 128; sum += n*n; }
      const rms = Math.sqrt(sum / data.length);
      const level = Math.max(0, Math.min(100, Math.round(rms * 360)));
      $("meterFill").style.width = level + "%"; $("levelText").textContent = level + "%";
      socket.emit("player:voice", {level});
    }, 100);
  } catch (e) {
    $("joinError").textContent = "Микрофонға рұқсат берілмеді. Браузерде микрофонға рұқсат беріңіз.";
  }
};
