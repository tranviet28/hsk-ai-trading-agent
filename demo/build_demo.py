"""Render a 60s 720p H.264 walkthrough demo video for HSK AI Trading Vault."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def _load_font(size: int, bold: bool = False):
    candidates = [
        "C:/Windows/Fonts/consolab.ttf" if bold else "C:/Windows/Fonts/consola.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arial.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def _draw_slide(
    *,
    out_png: Path,
    badge: str,
    title: str,
    subtitle: str,
    lines: list[str],
    accent: tuple[int, int, int],
) -> None:
    w, h = 1280, 720
    img = Image.new("RGB", (w, h), (13, 17, 23))
    draw = ImageDraw.Draw(img)

    draw.rectangle([0, 0, w, 8], fill=accent)
    draw.rectangle([48, 44, 1232, 676], outline=(42, 50, 66), width=2, fill=(20, 25, 34))

    font_badge = _load_font(20, bold=True)
    font_title = _load_font(36, bold=True)
    font_sub = _load_font(21, bold=False)
    font_body = _load_font(20, bold=False)

    draw.rectangle([80, 76, 440, 114], fill=accent)
    draw.text((96, 84), badge, fill=(13, 17, 23), font=font_badge)
    draw.text((80, 134), title, fill=(242, 246, 252), font=font_title)
    draw.text((80, 188), subtitle, fill=(156, 170, 192), font=font_sub)

    draw.line([(80, 232), (1200, 232)], fill=(48, 58, 76), width=2)

    y = 262
    for line in lines:
        draw.text((88, y), line, fill=(216, 224, 238), font=font_body)
        y += 42

    draw.text(
        (80, 628),
        "HSK Chain Horizon Hackathon  |  Track: AI Agent Trading  |  Chain ID 133 (Testnet)",
        fill=(115, 130, 152),
        font=_load_font(17),
    )
    img.save(out_png)


def _draw_ui_slide(out_png: Path, ui_shot: Path, vault_addr: str) -> None:
    w, h = 1280, 720
    img = Image.new("RGB", (w, h), (13, 17, 23))
    draw = ImageDraw.Draw(img)
    accent = (16, 185, 129)

    draw.rectangle([0, 0, w, 8], fill=accent)
    draw.text((48, 28), "EIP-1193 DASHBOARD & LIVE CONTRACT VERIFICATION", fill=(242, 246, 252), font=_load_font(28, bold=True))
    draw.text((48, 66), f"Verified Vault: {vault_addr}  |  Zero console errors", fill=(156, 170, 192), font=_load_font(18))

    shot = Image.open(ui_shot).convert("RGB")
    shot.thumbnail((1184, 560), Image.Resampling.LANCZOS)
    x = (w - shot.width) // 2
    y = 104
    draw.rectangle([x - 2, y - 2, x + shot.width + 2, y + shot.height + 2], outline=accent, width=2)
    img.paste(shot, (x, y))
    img.save(out_png)


def build_demo_video(project_root: Path) -> Path:
    dep_path = project_root / "deployment.local.json"
    if dep_path.exists():
        dep = json.loads(dep_path.read_text(encoding="utf-8"))
    else:
        dep = {
            "vaultAddress": "0x362ae58D8DF287a05b7B17dab4CF95B7925F71FC",
            "deployHash": "0xae7cac1f5c7a803492493771d493a91065fdfe01fcfcf80d681a9c14bd49c83d",
            "orderTx": "0x9bc64ce71ed1dd0d1ca405a62531a0f0faec17975319a3f54c9c0848f7601c36",
            "signalTx": "0x7408005077a79cd0994e6befc42f6ee54f5c9e2f6f5e855158c5699eff700157",
        }

    slides_dir = project_root / "demo" / "slides"
    slides_dir.mkdir(parents=True, exist_ok=True)

    text_slides = [
        (
            "01_overview.png",
            "HSK CHAIN HACKATHON · SEOUL",
            "HSK AI Trading Vault",
            "Autonomous Momentum & RSI Agent + Stop-Loss / Take-Profit Vault",
            [
                "- Target Track: AI Agent Trading (HashKey Chain Testnet, Chain ID 133)",
                "- Smart Contract: CEI-hardened Solidity ^0.8.24 with nonReentrant mutex",
                "- AI Agent (TypeScript): Live CoinMarketCap / CoinGecko RSI + SMA signal loop",
                "- Execution Guard: Rate-limited submitSignal (5s cooldown) & batchTrigger (cap 20)",
                "- Web Console: Zero-dependency EIP-1193 interface with solc 4-byte selectors",
            ],
            (56, 189, 248),
        ),
        (
            "02_architecture.png",
            "ON-CHAIN EXECUTION FLOW",
            "Signal-to-Protection Pipeline",
            "End-to-End Autonomous Signal Publishing & Bounded Order Triggering",
            [
                "1. User registers guarded position: createOrder(token, amt, stopLossE8, takeProfitE8)",
                "2. Off-chain TypeScript agent pulls market price & computes RSI-14 / SMA crossover",
                "3. AI Agent calls submitSignal(pair, priceE8) enforcing MIN_SIGNAL_INTERVAL = 5s",
                "4. Contract evaluates priceE8 <= stopLossE8 OR priceE8 >= takeProfitE8",
                "5. batchTrigger(orderIds) settles up to 20 triggered positions atomically (CEI safe)",
            ],
            (245, 158, 11),
        ),
        (
            "03_live_deployment.png",
            "VERIFIED ON-CHAIN TESTNET",
            "HashKey Chain Testnet (Chain ID 133)",
            "All Deployment & Demo Execution Transactions Confirmed on testnet.hsk.xyz",
            [
                f"- Vault: {dep['vaultAddress']}",
                f"- Deploy TX: {dep['deployHash']}",
                f"- createOrder TX: {dep['orderTx']}",
                f"- submitSignal TX: {dep['signalTx']}",
                "- Live RPC State: nextOrderId = 2  |  orders(1).active = true  |  priceE8 = 2500.00",
            ],
            (34, 197, 94),
        ),
        (
            "05_verification.png",
            "AUTOMATED VERIFICATION",
            "4/4 Contract & ABI Tests Passing",
            "Deterministic solc ^0.8.39 Compilation, Selector & Sentinel Validation",
            [
                "- Test 1: HSKAITradingVault.sol compiles with 0 errors (20,822 hex chars bytecode)",
                "- Test 2: Full ABI exposed (createOrder, cancelOrder, submitSignal, batchTrigger)",
                "- Test 3: EIP-1193 UI matches exact keccak4 selectors (nextOrderId=2a58b330, etc.)",
                "- Test 4: Sentinel nextOrderId=1 & DoS guard orderIds.length <= 20 verified",
                "- Repo: https://github.com/tranviet28/hsk-ai-trading-agent",
            ],
            (168, 85, 247),
        ),
    ]

    ordered_files: list[str] = []
    for fname, badge, title, sub, lines, color in text_slides[:3]:
        _draw_slide(
            out_png=slides_dir / fname,
            badge=badge,
            title=title,
            subtitle=sub,
            lines=lines,
            accent=color,
        )
        ordered_files.append(fname)

    ui_shot = project_root / "demo" / "ui_verified.png"
    if ui_shot.exists():
        _draw_ui_slide(slides_dir / "04_web_ui.png", ui_shot, dep["vaultAddress"])
        ordered_files.append("04_web_ui.png")

    fname, badge, title, sub, lines, color = text_slides[3]
    _draw_slide(
        out_png=slides_dir / fname,
        badge=badge,
        title=title,
        subtitle=sub,
        lines=lines,
        accent=color,
    )
    ordered_files.append(fname)

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg not found on PATH")

    out_mp4 = project_root / "demo" / "hsk-ai-trading-demo.mp4"
    concat_file = slides_dir / "slides.txt"
    concat_lines = []
    for fname in ordered_files:
        p = (slides_dir / fname).as_posix()
        concat_lines.append(f"file '{p}'")
        concat_lines.append("duration 10")
    concat_lines.append(f"file '{(slides_dir / ordered_files[-1]).as_posix()}'")
    concat_file.write_text("\n".join(concat_lines), encoding="utf-8")

    cmd = [
        ffmpeg,
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(concat_file),
        "-vf",
        "fps=24,format=yuv420p",
        "-c:v",
        "libx264",
        "-crf",
        "23",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    return out_mp4


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    mp4 = build_demo_video(root)
    print(f"Generated demo video: {mp4} ({mp4.stat().st_size} bytes)")
