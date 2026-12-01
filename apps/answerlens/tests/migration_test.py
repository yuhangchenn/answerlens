import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location('migration',Path(__file__).resolve().parents[1]/'scripts/migrate.py')
migration=importlib.util.module_from_spec(spec);spec.loader.exec_module(migration)


class MigrationTests(unittest.TestCase):
    def test_migration_preserves_source_progress_and_notes_and_keeps_backup(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);old=root/'Plannotator';new=root/'AnswerLens';state=root/'state';drafts=root/'drafts';drafts.mkdir()
            folder=old/'2026-session';folder.mkdir(parents=True);source=folder/'source.md';source.write_text('# 中文\n\n原文不能改变。\n')
            original=source.read_bytes();source_hash=hashlib.sha256(original).hexdigest()
            progress={'version':2,'documentHash':source_hash,'blocks':{'block-1':{'textHash':'a'*64,'textLength':8,'readRanges':[[1,4]]}},'legacyReadBlocks':[]}
            (folder/'reading-progress.json').write_text(json.dumps(progress))
            comment='正文里的 '+str(old/'file.md')+' 不应改写'
            (folder/'annotations.json').write_text(json.dumps({'version':1,'documentHash':source_hash,'snapshot':{'annotations':[{'id':'a','text':comment}]},'observedAt':1000}))
            (folder/'feedback.json').write_text(json.dumps({'target':str(source),'feedback':comment}))
            result=migration.migrate(old,new,state,drafts)
            self.assertFalse(old.exists());self.assertEqual((new/'2026-session/source.md').read_bytes(),original)
            self.assertEqual(json.loads((new/'2026-session/reading-progress.json').read_text()),progress)
            feedback=json.loads((new/'2026-session/feedback.json').read_text());self.assertEqual(feedback['target'],str(new/'2026-session/source.md'));self.assertEqual(feedback['feedback'],comment)
            self.assertTrue((Path(result['backup'])/'archive/2026-session/source.md').exists())
            self.assertTrue(migration.migrate(old,new,state,drafts)['alreadyMigrated'])

    def test_unsent_native_draft_import_and_destination_collision(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);old=root/'Plannotator';new=root/'AnswerLens';drafts=root/'drafts';drafts.mkdir()
            folder=old/'session';folder.mkdir(parents=True);source=folder/'source.md';source.write_text('原始内容')
            key=hashlib.sha256(source.read_bytes()).hexdigest()[:16]
            note={'id':'unsent','text':'未提交的阅读疑问','originalText':'内容'}
            (drafts/(key+'.json')).write_text(json.dumps({'annotations':[note],'draftGeneration':5,'ts':9999}))
            result=migration.migrate(old,new,root/'state',drafts)
            self.assertEqual(result['importedNativeAnnotations'],1)
            self.assertEqual(json.loads((new/'session/annotations.json').read_text())['snapshot']['annotations'],[note])
            old.mkdir()
            with self.assertRaises(RuntimeError):migration.migrate(old,new,root/'state',drafts)
            self.assertTrue(old.exists());self.assertTrue(new.exists())


if __name__=='__main__':unittest.main()
