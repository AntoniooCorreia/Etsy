import sys, importlib
import os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "examples"))
sys.path.insert(0, os.getcwd())
from PIL import Image
from covers import render_all
name, prevdir, outdir = sys.argv[1:4]
spec = importlib.import_module(f"spec_{name}").SPEC
import glob, re
pages = {int(re.findall(r"hi-(\d+)", p)[0]): Image.open(p) for p in glob.glob(f"{prevdir}/hi-*.png")}
render_all(spec, pages, outdir)
print("ok")
