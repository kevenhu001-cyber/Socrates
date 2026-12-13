// @ts-check
/**
 * Unit tests for routes/media/stt.ts — the cloud speech-to-text proxy.
 *
 * Scope is the pure surface: the MIME→format table the transcription
 * catalog keys on, and the ISO-639-1 language-hint guard. The proxied
 * upload path is exercised against the running server in dev/e2e.
 *
 * Run with: npm test
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { audioFormatOf, cleanTranscript, languageHintOf } from '../src/routes/media/stt.ts';

describe('stt route: audioFormatOf', () => {
  test('maps the browser MediaRecorder shapes', () => {
    assert.equal(audioFormatOf('audio/webm;codecs=opus'), 'webm');
    assert.equal(audioFormatOf('audio/webm'), 'webm');
    assert.equal(audioFormatOf('audio/mp4'), 'm4a');
    assert.equal(audioFormatOf('audio/ogg;codecs=opus'), 'ogg');
  });

  test('maps common upload shapes', () => {
    assert.equal(audioFormatOf('audio/mpeg'), 'mp3');
    assert.equal(audioFormatOf('audio/wav'), 'wav');
    assert.equal(audioFormatOf('audio/x-m4a'), 'm4a');
    assert.equal(audioFormatOf('audio/aac'), 'aac');
    assert.equal(audioFormatOf('audio/flac'), 'flac');
  });

  test('is case-insensitive and ignores codec parameters', () => {
    assert.equal(audioFormatOf('Audio/WebM;Codecs=opus'), 'webm');
  });

  test('rejects non-audio or unknown types instead of guessing', () => {
    assert.equal(audioFormatOf('video/quicktime'), null);
    assert.equal(audioFormatOf('text/plain'), null);
    assert.equal(audioFormatOf(''), null);
    assert.equal(audioFormatOf('application/octet-stream'), null);
  });
});

describe('stt route: languageHintOf', () => {
  test('extracts the ISO-639-1 primary subtag', () => {
    assert.equal(languageHintOf('zh-CN'), 'zh');
    assert.equal(languageHintOf('en-US'), 'en');
    assert.equal(languageHintOf('ja'), 'ja');
  });

  test('drops malformed input rather than forwarding it', () => {
    assert.equal(languageHintOf(''), undefined);
    assert.equal(languageHintOf('123'), undefined);
    assert.equal(languageHintOf('en-US-extra-long-junk ok'), undefined);
    assert.equal(languageHintOf(null), undefined);
    assert.equal(languageHintOf(undefined), undefined);
    assert.equal(languageHintOf(42), undefined);
  });
});

describe('stt route: cleanTranscript', () => {
  test('strips Fish diarization markers and collapses whitespace', () => {
    assert.equal(cleanTranscript('<|speaker:0|> hello there <|speaker:1|>hi'), 'hello there hi');
    assert.equal(cleanTranscript('  multiple\n\t whitespace  '), 'multiple whitespace');
  });

  test('leaves clean text untouched apart from trimming', () => {
    assert.equal(cleanTranscript('ordinary dictation text'), 'ordinary dictation text');
    assert.equal(cleanTranscript('  今天想学些什么  '), '今天想学些什么');
  });
});
