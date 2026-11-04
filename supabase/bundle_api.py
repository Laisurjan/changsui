"""把 Edge Function（index.ts＋_shared/engine.js＋_shared/core.js）合成單一檔案，
供 Supabase 網頁後台「Deploy a new function → Via Editor」直接貼上部署，不需要 Supabase CLI。
用法：python -X utf8 supabase/bundle_api.py  → 產生 supabase/dist/api_bundle.ts
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FN = ROOT / 'functions'


def module(name, path):
    """把一個 ES module 包成 const NAME = (() => { ...; return {匯出的名稱} })();"""
    src = path.read_text(encoding='utf-8')
    src = re.sub(r'^import .*?;\s*$', '', src, flags=re.M)  # 依賴由外層提供（E 已在外層定義）
    names = re.findall(r'^export\s+(?:async\s+)?(?:const|let|function)\s+([A-Za-z_$][\w$]*)', src, flags=re.M)
    src = re.sub(r'^export\s+', '', src, flags=re.M)
    return f'const {name} = (() => {{\n{src}\nreturn {{ {", ".join(names)} }};\n}})();\n'


index = (FN / 'api' / 'index.ts').read_text(encoding='utf-8')
index = re.sub(r'^import \* as [EC] from .*?;\s*$', '', index, flags=re.M)
head, sep, rest = index.partition('\n', )
# 第一行 // @ts-nocheck 保留在最上面；supabase-js 的 import 也要在最上面
imports = re.findall(r'^import .*?;\s*$', index, flags=re.M)
body = re.sub(r'^import .*?;\s*$', '', index, flags=re.M).replace('// @ts-nocheck', '')
out = '// @ts-nocheck\n// 自動產生，請勿手改：python -X utf8 supabase/bundle_api.py\n' + '\n'.join(i.strip() for i in imports) + '\n\n' \
    + module('E', FN / '_shared' / 'engine.js') + '\n' + module('C', FN / '_shared' / 'core.js') + '\n' + body
(ROOT / 'dist').mkdir(exist_ok=True)
(ROOT / 'dist' / 'api_bundle.ts').write_text(out, encoding='utf-8')
print('ok', len(out), 'chars')
