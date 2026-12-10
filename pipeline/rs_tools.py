"""Shared helpers for the Rippey Studios production pipeline.

Tools and media live outside the repo, in RIPPEY_STUDIO_HOME
(default: ~/RippeyStudio):
    tools/ffmpeg/bin, tools/blender, venv, productions/<name>/...
"""
import os
import shutil
from pathlib import Path

HOME = Path(os.environ.get("RIPPEY_STUDIO_HOME", Path.home() / "RippeyStudio"))


def ffmpeg_bin(name="ffmpeg"):
    local = HOME / "tools" / "ffmpeg" / "bin" / (name + ".exe")
    if local.exists():
        return str(local)
    found = shutil.which(name)
    if not found:
        raise FileNotFoundError(f"{name} not found: put it in {local.parent} or on PATH")
    return found


def blender_bin():
    for p in sorted((HOME / "tools").glob("blender*/blender.exe"), reverse=True):
        return str(p)
    found = shutil.which("blender")
    if not found:
        raise FileNotFoundError(f"blender not found: unzip it into {HOME / 'tools'}")
    return found


def production(name):
    return HOME / "productions" / name
