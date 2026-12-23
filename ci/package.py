"""Package the architecture-independent OpenWrt 24.10 scripts and LuCI assets."""
import gzip
import hashlib
import io
import json
import re
import stat
import tarfile
from pathlib import Path

OUT = Path('artifacts')
makefile = Path('luci-app-tpac-floorplan/Makefile').read_text()


def field(key, source=makefile):
    return re.search(rf'^{key}:=(\S+)$', source, re.M)[1]


VERSION = field('PKG_VERSION') + '-' + field('PKG_RELEASE')
HOOK = """#!/bin/sh
[ "$IPKG_NO_SCRIPT" = 1 ] && exit 0
[ -s "$IPKG_INSTROOT/lib/functions.sh" ] || exit 0
. "$IPKG_INSTROOT/lib/functions.sh"
default_METHOD "$0" "$@"
"""
LUCI_INSTALL = """#!/bin/sh
[ -z "$IPKG_INSTROOT" ] || exit 0
rm -f /tmp/luci-indexcache.*
/etc/init.d/rpcd reload
"""


def archive(entries):
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0, compresslevel=9) as stream:
        with tarfile.open(fileobj=stream, mode='w', format=tarfile.GNU_FORMAT) as tar:
            # opkg needs explicit directories on a clean installation.
            parents = {d.as_posix() for key in entries for d in Path(key).parents if d != Path('.')}
            for directory in sorted(parents):
                info = tarfile.TarInfo('./' + directory + '/')
                info.type, info.mode = tarfile.DIRTYPE, 0o755
                tar.addfile(info)
            for path, (raw, mode) in sorted(entries.items()):
                info = tarfile.TarInfo('./' + path)
                info.size, info.mode = len(raw), mode
                tar.addfile(info, io.BytesIO(raw))
    return buf.getvalue()


def package(name, depends, roots):
    version = VERSION
    data = {}
    for root, prefix in roots:
        for path in Path(root).rglob('*'):
            if path.is_symlink():
                raise ValueError(f'Unexpected symlink {path}')
            if not path.is_file() or path.name == '.DS_Store' or '__pycache__' in path.parts or path.suffix == '.pyc':
                continue
            dest = prefix + path.relative_to(root).as_posix()
            executable = path.stat().st_mode & stat.S_IXUSR
            data[dest] = (path.read_bytes(), 0o755 if executable else 0o644)
    metadata = f"""Package: {name}
Version: {version}
Architecture: all
Depends: {depends}
License: GPL-3.0-only AND Apache-2.0
Installed-Size: {sum(len(raw) for raw, _ in data.values())}
Description: TPAC {name} for OpenWrt 24.10
"""
    ctrl = {'control': (metadata.encode(), 0o644)}
    for method in ('postinst', 'prerm'):
        ctrl[method] = (HOOK.replace('METHOD', method).encode(), 0o755)
    ctrl['postinst-pkg'] = (LUCI_INSTALL.encode(), 0o755)
    ctrl['postrm'] = (LUCI_INSTALL.encode(), 0o755)
    blob = archive({'debian-binary': (b'2.0\n', 0o644), 'control.tar.gz': (archive(ctrl), 0o644),
                    'data.tar.gz': (archive(data), 0o644)})
    (OUT/f'{name}_{version}_all.ipk').write_bytes(blob)



package('luci-app-tpac-floorplan', 'luci-app-tpac',
        [('luci-app-tpac-floorplan/htdocs', 'www/'), ('luci-app-tpac-floorplan/root', '')])
ipk, = OUT.glob('*.ipk')
with tarfile.open(ipk) as pkg:
    with tarfile.open(fileobj=io.BytesIO(pkg.extractfile('./control.tar.gz').read())) as control:
        meta = control.extractfile('./control').read().decode()
        assert 'Conflicts:' not in meta and 'Replaces:' not in meta
        assert 'Depends: luci-app-tpac\n' in meta
    with tarfile.open(fileobj=io.BytesIO(pkg.extractfile('./data.tar.gz').read())) as data:
        entries = {f.name for f in data if f.isfile()}
        name = 'luci-app-tpac-floorplan'
        acl = json.load(data.extractfile(f'./usr/share/rpcd/acl.d/{name}.json'))[name]
        menu = json.load(data.extractfile(f'./usr/share/luci/menu.d/{name}.json'))['admin/services/tpac/floorplan']
        assert menu['action'] == {'type': 'template', 'path': 'tpac/floorplan'} and menu['depends']['acl'] == [name]
        template = './usr/share/ucode/luci/template/tpac/floorplan.ut'
        page = data.extractfile(template).read().decode()
        view = data.extractfile('./www/luci-static/resources/view/tpac/floorplan.js').read().decode()
        assert 'entityencode(ctx.authuser' in page and 'data-tpac-owner=' in page
        assert 'dataset.tpacOwner || null' in view and 'session' not in view + page
        assert set(acl['read']['ubus']) == {'tpac'}
        assert set(acl['read']['ubus']['tpac']) == {'floorplans', 'floorplan_read', 'floorplan_preview', 'product_photo'}
        assert acl['write'] == {'ubus': {'tpac': ['floorplan_update']}}
        assert './www/luci-static/resources/tpac_floorplan/vendor/LICENSE' in entries
        assert not any('prototype' in path or 'node_modules' in path for path in entries)
(OUT/'SHA256SUMS').write_text(hashlib.sha256(ipk.read_bytes()).hexdigest()+'  '+ipk.name+'\n')
assert './www/luci-static/resources/view/tpac/floorplan.js' in entries
assert './www/luci-static/resources/tpac_floorplan/worker.js' in entries
assert './www/luci-static/resources/tpac_floorplan/vendor/pdf.worker.js' in entries
assert './usr/share/rpcd/acl.d/luci-app-tpac-floorplan.json' in entries
assert all(p == template or p.startswith(('./www/luci-static/resources/', './usr/share/luci/menu.d/', './usr/share/rpcd/acl.d/')) for p in entries)
print(ipk.name, ipk.stat().st_size)
