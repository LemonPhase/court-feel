"""Runs one bundle in SpiderMonkey (through the PythonMonkey package, which embeds the engine) and
writes what it answers, one file per scenario and per function, as driver.mjs does.

Usage: python -I spidermonkey.py <bundle.js> <out dir>
"""

import json
import os
import platform
import re
import sys
from importlib import metadata

import pythonmonkey as pm

bundle, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)

with open(bundle, encoding="utf8") as f:
    pm.eval(f.read())


def path(kind: str, name: str) -> str:
    return os.path.join(out, f"{kind}-{re.sub(r'[^A-Za-z0-9]+', '_', name)}.json")


run = pm.eval("(name) => CrossEngine.run(name)")
math = pm.eval("(name) => CrossEngine.math(name)")
for name in pm.eval("CrossEngine.scenarios().join('|')").split("|"):
    with open(path("scenario", name), "w", encoding="utf8") as f:
        f.write(run(name))
for name in pm.eval("CrossEngine.mathNames().join('|')").split("|"):
    with open(path("math", name), "w", encoding="utf8") as f:
        f.write(math(name))

# the engine's version is in the name of the library the package ships (libmozjs-<version>.so)
libs = [n for n in os.listdir(os.path.dirname(pm.__file__)) if n.startswith("libmozjs")]
with open(os.path.join(out, "engine.json"), "w", encoding="utf8") as f:
    json.dump(
        {
            "runtime": f"PythonMonkey {metadata.version('pythonmonkey')}",
            "engine": f"SpiderMonkey ({', '.join(libs) or 'version unknown'})",
            "platform": f"{sys.platform} {platform.machine()}",
            "math": pm.eval("CrossEngine.math_kind()"),
        },
        f,
    )
