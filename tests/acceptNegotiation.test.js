import { describe, it, expect } from 'vitest';
import negotiate from '../nginx/negotiate.js';

const md = (accept) => negotiate.wantsMarkdown(accept);

describe('Accept negotiation for the Markdown copy of a page', () => {
  it('serves Markdown to a client that asks for it', () => {
    expect(md('text/markdown')).toBe('1');
    expect(md('text/markdown, */*;q=0.1')).toBe('1');
    expect(md('text/markdown;q=0.8, text/html;q=0.5')).toBe('1');
  });

  it('keeps HTML when it ranks higher', () => {
    expect(md('text/html, text/markdown;q=0.5')).toBe('');
    expect(md('text/markdown;q=0.5, */*')).toBe('');
  });

  it('gives a browser its HTML', () => {
    expect(md('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8')).toBe('');
    expect(md('*/*')).toBe('');
    expect(md('text/*')).toBe('');
  });

  it('breaks a tie for Markdown only when the client named it', () => {
    expect(md('text/markdown, text/html')).toBe('1');
    expect(md('text/html, text/markdown')).toBe('1');
    expect(md('text/html, */*')).toBe('');
  });

  it('serves HTML when Markdown is refused or nothing fits', () => {
    expect(md('text/markdown;q=0')).toBe('');
    expect(md('image/png')).toBe('');
    expect(md('')).toBe('');
    expect(md(undefined)).toBe('');
  });

  it('lets the most specific range decide a type', () => {
    expect(md('text/*;q=0.2, text/markdown;q=0.9')).toBe('1');
    expect(md('text/markdown;q=0.3, text/*;q=0.9')).toBe('');
  });

  it('reads the q-value whatever the spacing and case', () => {
    expect(md('TEXT/Markdown ; Q=1 , text/html ; q=0.5')).toBe('1');
    expect(md('text/markdown;q=junk, text/html;q=0.5')).toBe('1');
  });
});
