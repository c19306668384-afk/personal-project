# -*- coding: utf-8 -*-
"""
轻膳 LightDine — 食谱视频批量生成 / 合成工具

用法：
  # 1) 按分镜 JSON 批量生成 5 秒镜头片段（下载到 --dir）
  python make_recipe_video.py gen ^
      --storyboard storyboards/r1-chicken-brown-rice.json ^
      --dir "d:/project/menu_app/generated-videos/r1"

  # 2) 把目录下片段拼接 + 转场 + 压制 720p
  python make_recipe_video.py build ^
      --dir "d:/project/menu_app/generated-videos/r1" ^
      --out "d:/project/menu_app/generated-videos/r1-full-720p.mp4"

token 可通过环境变量 BUDDY_CLOUD_TOKEN 提供，省得每次手写。
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

BUDDY_CLOUD = os.environ.get(
    "BUDDY_CLOUD_SCRIPT",
    r"e:\WorkBuddy\resources\app\extensions\genie\out\extension\builtin"
    r"\buddy-multimodal-generation\scripts\buddy-cloud.py",
)

# AI 生成的视频尾帧经常崩坏，每段尾部裁掉一点
TAIL_CUT = 0.3
CROSSFADE = 0.4
OUT_W, OUT_H = 1280, 720
OUT_FPS = 24
CRF = "27"


def get_token(cli_token=None):
    tok = cli_token or os.environ.get("BUDDY_CLOUD_TOKEN")
    if not tok:
        print("[错误] 缺少 token：用 --token 或设置环境变量 BUDDY_CLOUD_TOKEN", file=sys.stderr)
        sys.exit(1)
    return tok


def run(cmd):
    return subprocess.run(
        [sys.executable] + cmd,
        capture_output=True, text=True, encoding="utf-8", errors="ignore",
    )


def submit_video(prompt, token):
    """提交生成任务，返回 jobId"""
    r = run([BUDDY_CLOUD, "video", prompt, "--token", token, "--no-poll"])
    if r.returncode != 0:
        print("[提交失败]", r.stdout, r.stderr, file=sys.stderr)
        return None
    txt = (r.stdout or "") + (r.stderr or "")
    # jobId 通常是 15 位以上纯数字
    m = re.search(r"\b(\d{15,})\b", txt)
    if m:
        return m.group(1)
    try:
        data = json.loads(r.stdout)
        for key in ("jobId", "job_id", "id", "taskId", "task_id"):
            if key in data:
                return str(data[key])
    except Exception:
        pass
    print("[警告] 未能解析 jobId，原始输出：\n", txt[:500], file=sys.stderr)
    return None


def poll_video(job_id, token, max_wait=600, interval=8):
    """轮询任务，返回可下载的视频 URL"""
    waited = 0
    while waited < max_wait:
        r = run([BUDDY_CLOUD, "status", job_id, "--type", "video", "--token", token])
        txt = (r.stdout or "") + (r.stderr or "")
        m = re.search(r"https?://[^\s\"']+\.mp4[^\s\"']*", txt)
        if m:
            return m.group(0)
        if any(k in txt for k in ("失败", "failed", "error", "FAILED")):
            print(f"[失败] job {job_id}：{txt[:300]}", file=sys.stderr)
            return None
        time.sleep(interval)
        waited += interval
        print(f"  ...等待 {job_id}（{waited}s）")
    print(f"[超时] job {job_id}", file=sys.stderr)
    return None


def check_video(job_id, token):
    """单次状态查询（不阻塞）→ ('done', url) / ('running', None) / ('failed', 错误信息)"""
    r = run([BUDDY_CLOUD, "status", job_id, "--type", "video", "--token", token])
    txt = (r.stdout or "") + (r.stderr or "")
    m = re.search(r"https?://[^\s\"']+\.mp4[^\s\"']*", txt)
    if m:
        return "done", m.group(0)
    if any(k in txt for k in ("失败", "failed", "FAILED", '"error"', "error")):
        return "failed", txt[:200]
    return "running", None


def download(url, dest):
    import urllib.request
    dest.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(url, str(dest))
    return dest.stat().st_size


def cmd_gen(args):
    token = get_token(args.token)
    sb = json.loads(Path(args.storyboard).read_text(encoding="utf-8"))
    prefix = sb.get("stylePrefix", "")
    out_dir = Path(args.dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    shots = sb["shots"]
    print(f"菜名：{sb.get('recipeName','')}  镜头数：{len(shots)}")

    # jobId 落盘，中途中断后重跑可续上（不会重复提交、不会白等）
    jobs_file = out_dir / "_jobs.json"
    saved = {}
    if jobs_file.exists() and not args.force:
        try:
            saved = json.loads(jobs_file.read_text(encoding="utf-8"))
            print(f"  发现已有任务记录，复用 {len(saved)} 个 jobId")
        except Exception:
            saved = {}

    # 服务端并发上限为 2（超出会报 concurrent slot limit exceeded），
    # 所以按批次：一次放行 concurrency 个，完成一个补一个。
    conc = args.concurrency
    pending = [s for s in shots if not (out_dir / f"{s['id']}.mp4").exists()]
    inflight = {}   # shot_id -> [job_id, 已等待秒数]
    failed = []

    while pending or inflight:
        # 补提交，直到飞行中达到并发上限
        while pending and len(inflight) < conc:
            s = pending.pop(0)
            jid = saved.get(s["id"])
            if jid:
                print(f"  复用 {s['id']}（{s['title']}）→ job {jid}")
            else:
                jid = submit_video((prefix + s["prompt"]).strip(), token)
                if not jid:
                    # 多半是并发占满，放回队首稍后重试
                    pending.insert(0, s)
                    time.sleep(args.interval)
                    break
                print(f"  提交 {s['id']}（{s['title']}）→ job {jid}")
                saved[s["id"]] = jid
                jobs_file.write_text(
                    json.dumps(saved, ensure_ascii=False, indent=2), encoding="utf-8"
                )
                time.sleep(1)
            inflight[s["id"]] = [jid, 0]

        if not inflight:
            break

        # 轮询当前批次
        for sid in list(inflight.keys()):
            jid, waited = inflight[sid]
            st, val = check_video(jid, token)
            if st == "done":
                size = download(val, out_dir / f"{sid}.mp4")
                print(f"  ✔ {sid} 下载完成 {size / 1024 / 1024:.2f}MB")
                del inflight[sid]
            elif st == "failed":
                print(f"  ✘ {sid} 失败：{val}")
                del inflight[sid]
                failed.append(sid)
            else:
                inflight[sid][1] = waited + args.interval
                if inflight[sid][1] >= args.max_wait:
                    print(f"  ✘ {sid} 超时（{args.max_wait}s），跳过")
                    del inflight[sid]
                    failed.append(sid)

        if inflight:
            print(f"  ...等待中 {list(inflight.keys())}")
            time.sleep(args.interval)

    done = len([s for s in shots if (out_dir / f"{s['id']}.mp4").exists()])
    msg = f"\n完成 {done}/{len(shots)} 个镜头 → {out_dir}"
    if failed:
        msg += f"\n失败镜头：{failed}（删掉对应 mp4 后重跑本命令即可重试）"
    print(msg)


def cmd_build(args):
    from moviepy import VideoFileClip, concatenate_videoclips

    src = Path(args.dir)
    files = sorted(src.glob("*.mp4"))
    if not files:
        print("[错误] 目录里没有 mp4", file=sys.stderr)
        sys.exit(1)
    print(f"拼接 {len(files)} 个片段：{[f.name for f in files]}")

    # 转场效果（moviepy 版本差异时自动降级为硬切）
    crossfade = None
    try:
        from moviepy.video.fx import CrossFadeIn
        crossfade = CrossFadeIn
    except Exception:
        try:
            from moviepy import vfx
            crossfade = vfx.CrossFadeIn
        except Exception:
            print("  （未找到转场效果，使用硬切）")

    clips = []
    for f in files:
        c = VideoFileClip(str(f))
        dur = max(0.5, c.duration - TAIL_CUT)
        c = c.subclipped(0, dur).resized((OUT_W, OUT_H))
        if crossfade and len(clips) > 0:
            try:
                c = c.with_effects([crossfade(CROSSFADE)])
            except Exception:
                pass
        clips.append(c)

    final = concatenate_videoclips(clips, method="compose")
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    # moviepy 2.x 用 write_videofile（1.x 是 write_videoclip）
    writer = getattr(final, "write_videofile", None) or final.write_videoclip
    writer(
        str(out),
        fps=OUT_FPS,
        codec="libx264",
        audio=False,
        ffmpeg_params=["-crf", CRF, "-preset", "veryfast",
                       "-pix_fmt", "yuv420p", "-movflags", "+faststart"],
        logger="bar",
    )
    mb = out.stat().st_size / 1024 / 1024
    print(f"\n✔ 输出：{out}  {final.duration:.1f}s  {mb:.2f}MB")


def main():
    ap = argparse.ArgumentParser(description="食谱视频生成/合成工具")
    sub = ap.add_subparsers(dest="cmd", required=True)

    g = sub.add_parser("gen", help="按分镜批量生成镜头")
    g.add_argument("--storyboard", required=True)
    g.add_argument("--dir", required=True)
    g.add_argument("--token", default=None)
    g.add_argument("--force", action="store_true", help="已存在也重新生成")
    g.add_argument("--concurrency", type=int, default=2, help="并行任务数，服务端上限 2")
    g.add_argument("--interval", type=int, default=10, help="轮询间隔秒")
    g.add_argument("--max-wait", type=int, default=600, help="单个镜头最长等待秒")
    g.set_defaults(func=cmd_gen)

    b = sub.add_parser("build", help="拼接并压制")
    b.add_argument("--dir", required=True)
    b.add_argument("--out", required=True)
    b.set_defaults(func=cmd_build)

    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
