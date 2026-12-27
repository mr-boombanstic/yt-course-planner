import { describe, expect, it } from 'vitest';
import {
  extractPlayerResponseFromHtml,
  formatChaptersAsDescriptionText,
  normalizeUploadedTranscript,
  parseYouTubeJson3ToTranscript,
  parseYouTubeXmlToTranscript,
  pickBestCaptionTrack,
} from '../lib/transcriptFetcher';

describe('Transcript Fetcher Parsers', () => {
  it('extracts ytInitialPlayerResponse JSON from watch HTML safely', () => {
    const html = `
      <script>var ytInitialPlayerResponse = {"videoDetails":{"title":"JS {Course}","lengthSeconds":"1800","shortDescription":"0:00 Intro\\n12:00 Functions"}};</script>
    `;
    const parsed = extractPlayerResponseFromHtml(html) as {
      videoDetails: { title: string; lengthSeconds: string; shortDescription: string };
    };
    expect(parsed).not.toBeNull();
    expect(parsed.videoDetails.title).toBe('JS {Course}');
    expect(parsed.videoDetails.lengthSeconds).toBe('1800');
  });

  it('prefers manual English caption track over auto-generated track', () => {
    const tracks = [
      { baseUrl: 'https://example.com/auto-en', languageCode: 'en', kind: 'asr' },
      { baseUrl: 'https://example.com/manual-en', languageCode: 'en' },
      { baseUrl: 'https://example.com/hi', languageCode: 'hi' },
    ];
    expect(pickBestCaptionTrack(tracks, 'en')?.baseUrl).toBe('https://example.com/manual-en');
  });

  it('converts YouTube JSON3 and XML timedtext captions into timestamped lines', () => {
    const json3 = {
      events: [
        { tStartMs: 0, segs: [{ utf8: 'Welcome ' }, { utf8: 'to functions.' }] },
        { tStartMs: 75000, segs: [{ utf8: 'Now let us talk about arrays.' }] },
      ],
    };
    const text = parseYouTubeJson3ToTranscript(json3);
    expect(text).toBe('0:00 Welcome to functions.\n1:15 Now let us talk about arrays.');

    const xml = `<transcript><text start="0.2" dur="2.0">Hello &amp; welcome</text><text start="62.9" dur="3.0">Functions &lt;intro&gt;</text></transcript>`;
    expect(parseYouTubeXmlToTranscript(xml)).toBe('0:00 Hello & welcome\n1:02 Functions <intro>');
  });

  it('normalizes uploaded JSON3, XML, VTT, SRT, SBV, and TXT files cleanly', () => {
    const json3Raw = JSON.stringify({
      events: [{ tStartMs: 5000, segs: [{ utf8: 'Intro' }] }],
    });
    expect(normalizeUploadedTranscript(json3Raw, 'video.json3')).toEqual({
      text: '0:05 Intro',
      detectedFormat: 'json3',
    });

    const xmlRaw = '<transcript><text start="10">Topic one</text></transcript>';
    expect(normalizeUploadedTranscript(xmlRaw, 'caps.xml')).toEqual({
      text: '0:10 Topic one',
      detectedFormat: 'xml',
    });

    const sbvRaw = '0:00:00.000,0:00:05.000\nWelcome to SBV';
    expect(normalizeUploadedTranscript(sbvRaw, 'captions.sbv').detectedFormat).toBe('sbv');

    const vttRaw = 'WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nHello';
    expect(normalizeUploadedTranscript(vttRaw, 'captions.vtt').detectedFormat).toBe('vtt');

    const srtRaw = '1\n00:00:00,000 --> 00:00:05,000\nHello SRT';
    expect(normalizeUploadedTranscript(srtRaw, 'captions.srt').detectedFormat).toBe('srt');

    expect(normalizeUploadedTranscript('0:00 Hello\n1:00 World', 'notes.txt').detectedFormat).toBe('txt');
  });

  it('formats structured chapters cleanly as description timestamp text', () => {
    const formatted = formatChaptersAsDescriptionText([
      { title: 'Functions', startSec: 540, endSec: 1200 },
      { title: 'Intro', startSec: 0, endSec: 540 },
      { title: 'Deployment', startSec: 3725, endSec: 4000 },
    ]);
    expect(formatted).toBe('0:00 Intro\n9:00 Functions\n1:02:05 Deployment');
  });
});
