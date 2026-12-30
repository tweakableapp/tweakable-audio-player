// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// Unit tests for the Info dialog's words in each language (itemInfo.ts): a
// tag's name, and a list of values joined the way the language lists them
// (Japanese with 、, full-width colons and parentheses).
//==============================================================================

import { describe, expect, it } from 'vitest';
import { ContextServer } from '../context';
import { tagLabel, valueText } from './itemInfo';

describe('the Info dialog in each language', () => {
  it('names an ID3 frame in the language, its id after it', () => {
    expect(tagLabel(ContextServer.createBasic('en'), 'ID3v2.4', 'TCOM')).toBe('Composer (TCOM)');
    expect(tagLabel(ContextServer.createBasic('ja'), 'ID3v2.4', 'TCOM')).toBe('作曲者（TCOM）');
    expect(tagLabel(ContextServer.createBasic('de'), 'ID3v2.4', 'TXXX:mood')).toBe(
      'Benutzerdefinierter Text - mood (TXXX)',
    );
    expect(tagLabel(ContextServer.createBasic('ja'), 'ID3v2.4', 'TXXX:mood')).toBe(
      'ユーザーテキスト：mood（TXXX）',
    );
  });

  it('joins a list of values as the language lists them', () => {
    expect(valueText(ContextServer.createBasic('en'), ['Ann', 'Bob'])).toBe('Ann, Bob');
    expect(valueText(ContextServer.createBasic('ja'), ['Ann', 'Bob'])).toBe('Ann、Bob');
  });

  it("puts a comment's description before its text with the language's colon", () => {
    const comment = { description: 'Note', text: 'hi' };
    expect(valueText(ContextServer.createBasic('en'), comment)).toBe('Note: hi');
    expect(valueText(ContextServer.createBasic('fr'), comment)).toBe('Note : hi');
    expect(valueText(ContextServer.createBasic('ja'), comment)).toBe('Note：hi');
  });

  it("sums up binary data in the language's units", () => {
    const owner = (n: number) => ({ owner_identifier: 'x', data: new Uint8Array(n) });
    expect(valueText(ContextServer.createBasic('en'), owner(3 * 1024))).toBe('x (3 KB)');
    expect(valueText(ContextServer.createBasic('fr'), owner(3 * 1024))).toBe('x (3 Ko)');
    expect(valueText(ContextServer.createBasic('de'), owner(1.5 * 1024 * 1024))).toBe('x (1,5 MB)');
    expect(valueText(ContextServer.createBasic('fr'), owner(12))).toBe('x (12 o)');
    expect(valueText(ContextServer.createBasic('ja'), owner(3 * 1024))).toBe('x（3 KB）');
  });
});
