#!/usr/bin/python3
"""One-time, backed-up migration; never used as a background service."""
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil


def digest(value):
    return hashlib.sha256(value).hexdigest()


def write_json(path, value):
    temporary = path.with_name('.' + path.name + '.migration.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    os.replace(temporary, path)


def migrate(old, new, state, drafts):
    old, new, state, drafts = map(Path, (old, new, state, drafts))
    if not old.exists():
        if new.exists():
            return {'alreadyMigrated': True, 'archive': str(new)}
        raise RuntimeError('旧归档目录不存在')
    if new.exists():
        raise RuntimeError('目标目录已经存在；保留双方数据，未执行覆盖')
    backup = state / 'migrations' / datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    backup.mkdir(parents=True, mode=0o700)
    shutil.copytree(old, backup / 'archive')
    sources = {str(path.relative_to(old)): digest(path.read_bytes()) for path in old.glob('*/source.md')}
    imported = 0
    # Import matching unsent native drafts before their path changes.
    for source in old.glob('*/source.md'):
        source_hash = digest(source.read_bytes())
        keys = [source_hash[:16], 'file-' + digest(('v1|file|' + str(source.resolve())).encode())[:16]]
        candidates = []
        for key in keys:
            path = drafts / (key + '.json')
            if not path.is_file():
                continue
            value = json.loads(path.read_text())
            tombstone = drafts / (key + '.deleted.json')
            deleted = json.loads(tombstone.read_text()).get('draftGeneration', -1) if tombstone.exists() else -1
            if value.get('draftGeneration', 0) <= deleted:
                continue
            if any(value.get(field) for field in ['annotations', 'codeAnnotations', 'globalAttachments']):
                candidates.append(value)
                native_backup = backup / 'native-drafts'
                native_backup.mkdir(exist_ok=True)
                shutil.copy2(path, native_backup / path.name)
        if not candidates:
            continue
        latest = max(candidates, key=lambda item: (item.get('draftGeneration', 0), item.get('ts', 0)))
        target = source.parent / 'annotations.json'
        stored = json.loads(target.read_text()) if target.exists() else None
        if stored and stored.get('observedAt', 0) >= latest.get('ts', 0):
            continue
        snapshot = {name: latest.get(name, []) for name in ['annotations', 'codeAnnotations', 'globalAttachments']}
        snapshot.update(draftGeneration=latest.get('draftGeneration', 0), ts=latest.get('ts', 0))
        write_json(target, {'version': 1, 'documentHash': source_hash, 'snapshot': snapshot,
                           'observedAt': latest.get('ts', 0), 'importedFromNativeDraft': True})
        imported += len(snapshot['annotations']) + len(snapshot['codeAnnotations'])
    old_absolute, new_absolute = str(old.resolve()), str(new.resolve())
    mappings = [(str(old.absolute()), str(new.absolute())), (old_absolute, new_absolute)]
    known_paths = {'path', 'filePath', 'originalPath', 'sourceFilePath', 'target'}
    def update_paths(value, field=''):
        if isinstance(value, dict):
            return {key: update_paths(item, key) for key, item in value.items()}
        if isinstance(value, list):
            return [update_paths(item, field) for item in value]
        if field in known_paths and isinstance(value, str):
            for original, replacement in mappings:
                if value.startswith(original + os.sep):
                    return replacement + value[len(original):]
        return value
    old.rename(new)
    for path in new.glob('*/*.json'):
        if path.is_symlink():
            continue
        value = json.loads(path.read_text())
        updated = update_paths(value)
        if updated != value:
            write_json(path, updated)
    for name, expected in sources.items():
        if digest((new / name).read_bytes()) != expected:
            raise RuntimeError('正文校验失败，完整迁移前备份位于 ' + str(backup))
    manifest = {'version': 1, 'from': old_absolute, 'to': new_absolute,
                'sourceHashes': sources, 'importedNativeAnnotations': imported, 'backup': str(backup)}
    write_json(backup / 'migration.json', manifest)
    write_json(state / 'migration.json', manifest)
    return manifest


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description='Migrate Plannotator archives to AnswerLens with backup')
    parser.add_argument('--old', required=True)
    parser.add_argument('--new', required=True)
    parser.add_argument('--state', required=True)
    parser.add_argument('--drafts', required=True)
    args = parser.parse_args()
    result = migrate(args.old, args.new, args.state, args.drafts)
    print(json.dumps({'documents': len(result.get('sourceHashes', {})),
                      'importedNativeAnnotations': result.get('importedNativeAnnotations', 0),
                      'backup': result.get('backup'), 'alreadyMigrated': result.get('alreadyMigrated', False)}, ensure_ascii=False))
