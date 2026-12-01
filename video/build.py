# Builds the demo video in the cloud (GitHub Actions): real app screenshots + slides made from
# the recorded testnet data, narration by edge-tts (Ava), 48 kHz audio, no music, no noise effects.
# Run from the repo root, with the demo served on 127.0.0.1:4173:  python video/build.py
import asyncio, json, subprocess, sys, urllib.request
from pathlib import Path

import edge_tts
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "video" / "out"; OUT.mkdir(parents=True, exist_ok=True)
APP = "http://127.0.0.1:4173/web/"
VOICE = "en-US-AvaMultilingualNeural"
LIVE = "https://jenniferevangelista-de.github.io/night-guard-verified/"

census = json.load(open(ROOT / "docs/census.json"))["summary"]
TOTAL, PASS = census["checked"], census["count"]["OK"]
FAIL_PCT = round(100 * (TOTAL - PASS) / TOTAL)
flows = json.load(open(ROOT / "docs/flows.json"))
reg = json.load(open(ROOT / "agent/registered.json"))
spons = json.load(open(ROOT / "docs/sponsored.json"))[-1]
ask = next(f for f in reversed(flows) if f["record"]["verdict"] == "ASK" and f["record"]["decision"]["action"] == "approved")
ok = next(f for f in reversed(flows) if f["record"]["verdict"] == "OK")
tx = lambda f, word: next(s["tx"] for s in f["steps"] if word in s["what"] and s.get("tx"))
MERCHANT_BADGE = reg["merchant"]["badge"]
badge_json = json.load(urllib.request.urlopen(f"https://agent-registry-mcp.concordium.com/v1/check-badge/{MERCHANT_BADGE}", timeout=30))

CSS = """
*{box-sizing:border-box}body{margin:0;width:1920px;height:1080px;background:#f6f3ec;color:#0f1b3d;
font-family:'Segoe UI',Roboto,'Noto Sans',system-ui,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:110px 150px}
h1{font-size:76px;line-height:1.1;margin:0 0 30px}h1 em{font-style:normal;color:#3a3fd8}
p{font-size:38px;line-height:1.45;color:#55607e;margin:0 0 18px;max-width:1500px}
.k{font-size:30px;letter-spacing:.12em;text-transform:uppercase;color:#3a3fd8;font-weight:700;margin-bottom:26px}
.row{display:flex;gap:40px;align-items:stretch}.card{background:#fff;border:2px solid #e3ddd0;border-radius:28px;padding:40px 46px;flex:1}
.card h2{margin:0 0 16px;font-size:44px}.card p{font-size:32px}
code,pre{font-family:Consolas,'DejaVu Sans Mono',monospace}pre{font-size:27px;line-height:1.4;background:#0f1b3d;color:#e8ecff;
border-radius:24px;padding:36px 44px;margin:0;white-space:pre-wrap;word-break:break-all}
.big{font-size:230px;font-weight:800;line-height:1;color:#0f1b3d}.big span{color:#c62828}
.tx{font-size:28px;color:#3a3fd8;font-family:Consolas,monospace}.stop{color:#c62828}.okc{color:#1b7a43}.askc{color:#a35a00}
ol{font-size:36px;line-height:1.6;margin:0;padding-left:50px}li b{color:#0f1b3d}
"""
short = lambda h: f"{h[:10]}…{h[-6:]}"

def slide(body): return f"<!doctype html><meta charset=utf-8><style>{CSS}</style><body>{body}</body>"

SLIDES = {
 "wallet": slide(f"""<div class=k>A normal wallet</div><div class=row>
  <div class=card><h2>Send 2 CCD</h2><p>To: 4CGiHvjApB…pRptt</p><p style="margin-top:60px;font-size:44px;color:#0f1b3d"><b>[ Sign ]</b></p>
  <p>It cannot tell Lucy who is behind the agent.</p></div>
  <div class=card style="border-color:#c62828"><h2 class=stop>Night Guard: STOP</h2><p>The badge is real, but this account is not the one the agent registered.</p>
  <p>Answer from the Concordium Agent Registry, live, in about a second.</p></div></div>"""),
 "registry": slide(f"""<div class=k>The registry's own answer · Concordium testnet</div>
  <pre>{json.dumps({k: badge_json.get(k) for k in ("badge_valid", "token_id", "issues")} | {"on_chain": {k: (badge_json.get("on_chain") or {}).get(k) for k in ("owner_account", "status", "metadata_hash_hex")}, "checks": {k: v for k, v in (badge_json.get("checks") or {}).items() if k in ("on_chain_agent_found", "status_active", "card_fetched", "hash_matches_on_chain", "owner_matches", "verify_present")}}, indent=1)}</pre>"""),
 "census": slide(f"""<div class=k>Every agent on Concordium testnet, checked · {census['measured_at'][:10]}</div>
  <div class=big>{PASS:,} <span style="color:#55607e;font-size:120px">of</span> {TOTAL:,}</div>
  <p style="margin-top:40px">pass the full check. <b class=stop>{FAIL_PCT}% would not get Lucy's money:</b> card missing or changed, revoked, or badge incomplete.</p>
  <p>Median time of one full check: {census['median_ms']} ms.</p>"""),
 "ana": slide(f"""<div class=k>ASK ANA · the family decides</div><h1>Ana answers with <em>her own signature</em>, on chain.</h1>
  <p>Approved: <span class=tx>ccdexplorer.io/testnet/transaction/{short(tx(ask,'Ana'))}</span></p>
  <p>If she refuses, nothing moves. Refusals are recorded on chain too.</p>"""),
 "x402": slide(f"""<div class=k>Agent payment over x402</div><ol>
  <li>PharmaBot answers <b>402</b>: price, account, order reference</li>
  <li>Lucy pays on chain, with the reference in the memo</li>
  <li>PharmaBot reads the chain and delivers <b>once</b>: refill #1042</li></ol>
  <p style="margin-top:40px">Payment: <span class=tx>{short(tx(ask,'Lucy paid'))}</span></p>"""),
 "sponsor": slide(f"""<div class=k>Sponsored transaction · protocol-level</div><h1>Lucy holds no CCD for fees.</h1>
  <div class=row><div class=card><h2>Lucy</h2><p class=big style="font-size:110px">{spons['lucy_delta_ccd']:+g} CCD</p><p>exactly the price</p></div>
  <div class=card><h2>Merchant</h2><p class=big style="font-size:110px">{spons['shop_delta_ccd']:+g} CCD</p><p>exactly the price</p></div>
  <div class=card><h2>Sponsor</h2><p class=big style="font-size:110px">paid</p><p>the fee, signing the same transaction</p></div></div>"""),
 "record": slide(f"""<div class=k>The record of every verdict</div><h1>Only the <em>fingerprint</em> goes on chain.</h1>
  <pre>SHA-256 of the canonical record
{ok['steps'][-1]['what'].split(': ')[-1]}  →  tx {short(tx(ok,'fingerprint'))}</pre>
  <p style="margin-top:30px">Never the message, never personal data. The family can prove later what was decided, and by whom.</p>"""),
 "prod": slide("""<div class=k>Path to production</div><ol>
  <li>The same Agent Registry and CIS-8 contracts, on mainnet</li>
  <li>Wallets call one check before any agent payment</li>
  <li>A sponsor account with a cap per household for the fees</li></ol>"""),
 "end": slide(f"""<h1 style="font-size:110px">Night Guard <em>Verified</em></h1><p style="font-size:52px;color:#0f1b3d">Know who answers before you pay.</p>
  <p style="margin-top:50px">Try it live: <span class=tx style="font-size:38px">{LIVE.replace('https://','')}</span></p>"""),
}

# (image, narration). Images: "app:<query>" = screenshot of the real demo; otherwise a slide name.
SCENES = [
 ("app:?case=swap", "Lucy is seventy-four. An AI agent asks her to pay two CCD to a new account, and it shows a real Concordium badge."),
 ("wallet", "A normal wallet shows her an address and a Sign button. It cannot tell her who is behind the agent. So I built Night Guard Verified. Before Lucy pays, it asks the Concordium Agent Registry: who answers for this agent, and is this account theirs? Here the badge is real, but the money would go to a wallet the agent never registered. Stop."),
 ("registry", "This answer is read live from Concordium testnet: the owner, the status, and the fingerprint of the agent's public card, all recorded on chain."),
 ("census", f"I ran the same check on every agent in the testnet registry. Only {PASS:,} of {TOTAL:,} pass. {FAIL_PCT} percent would not get Lucy's money."),
 ("app:?case=big", "When the account is the right one, but the amount is large, Night Guard does not decide alone. It asks Ana, Lucy's daughter."),
 ("ana", "Ana sees the evidence and answers with her own signature, written on chain. If she refuses, nothing moves."),
 ("x402", "Then the merchant asks for payment over x402: a 402 answer with the price and an order reference. Lucy pays on chain with that reference. The merchant reads the chain, and delivers once."),
 ("sponsor", "Lucy holds no CCD for fees. A separate sponsor account signs the same transaction and pays the fee. Lucy paid exactly the price."),
 ("app:?case=shop", "Once the agent is established, its account is linked, and the amount is small, Night Guard says OK, and she pays in one tap."),
 (f"app:?who={reg['night-guard']['solana_address']}", "Night Guard holds itself to the same rule. It is a registered agent, its card is pinned on chain, and its Solana key is linked through the External Key Registry. Look up that Solana address, and the registry returns Night Guard."),
 ("record", "Every verdict leaves a record. Only its SHA-256 fingerprint goes on chain, never the message, so the family can prove later what was decided, and by whom."),
 ("prod", "To go live: the same contracts on mainnet, wallets calling one check before any agent payment, and a capped sponsor for the fees."),
 ("end", "Night Guard Verified. Know who answers before you pay. Try it live."),
]

def run(*a): subprocess.run(a, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
def dur(p): return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)], capture_output=True, text=True, check=True).stdout)

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        pg = await b.new_page(viewport={"width": 1600, "height": 900}, device_scale_factor=1.2)
        for i, (img, _) in enumerate(SCENES):
            png = OUT / f"s{i:02d}.png"
            if img.startswith("app:"):
                await pg.goto(APP + img[4:]); await pg.wait_for_selector(".verdict.STOP, .verdict.ASK, .verdict.OK", timeout=60000)
                await pg.wait_for_timeout(800)
            else:
                await pg.set_content(SLIDES[img]); await pg.set_viewport_size({"width": 1920, "height": 1080})
                await pg.screenshot(path=str(png), scale="css"); await pg.set_viewport_size({"width": 1600, "height": 900}); continue
            await pg.screenshot(path=str(png))
        await b.close()
    clips = []
    for i, (_, text) in enumerate(SCENES):
        mp3 = OUT / f"s{i:02d}.mp3"; wav = OUT / f"s{i:02d}.wav"
        await edge_tts.Communicate(text, VOICE, rate="+0%").save(str(mp3))
        # 0.35 s of digital silence before and 0.45 s after each line; 48 kHz stereo
        run("ffmpeg", "-y", "-i", str(mp3), "-af", "adelay=350|350,apad=pad_dur=0.45,aresample=48000", "-ac", "2", "-ar", "48000", str(wav))
        d = dur(wav); n = int(d * 30)
        mp4 = OUT / f"s{i:02d}.mp4"
        run("ffmpeg", "-y", "-loop", "1", "-i", str(OUT / f"s{i:02d}.png"), "-i", str(wav),
            "-vf", f"scale=3840:2160,zoompan=z='1+0.035*on/{n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={n}:s=1920x1080:fps=30,format=yuv420p",
            "-frames:v", str(n), "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest", str(mp4))
        clips.append(mp4)
    (OUT / "list.txt").write_text("".join(f"file '{c.name}'\n" for c in clips))
    final = OUT / "night-guard-verified.mp4"
    run("ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(OUT / "list.txt"), "-c:v", "libx264", "-crf", "18", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(final))
    total = dur(final)
    # No hiss: the gaps between lines must be digital silence. Measure the loudest sample in the first 0.3 s of every line.
    gaps = []
    for i in range(len(SCENES)):
        r = subprocess.run(["ffmpeg", "-t", "0.3", "-i", str(OUT / f"s{i:02d}.wav"), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True)
        gaps.append(next((l.split("max_volume:")[1].strip() for l in r.stderr.splitlines() if "max_volume" in l), "?"))
    audio = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=sample_rate,channels", "-of", "csv=p=0", str(final)], capture_output=True, text=True).stdout.strip()
    words = sum(len(t.split()) for _, t in SCENES)
    (OUT / "report.json").write_text(json.dumps({"seconds": round(total, 1), "words": words, "scenes": len(SCENES), "pass": PASS, "total": TOTAL, "audio_rate_channels": audio, "gap_max_volume": gaps}, indent=1))
    print(f"video {total:.1f} s, {words} words")
    if total > 179: sys.exit("longer than 3 minutes")

asyncio.run(main())
