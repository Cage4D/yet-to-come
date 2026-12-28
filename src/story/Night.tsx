'use client';
import { useEffect } from 'react';
import { startNight } from './start';

export function Night() {
  useEffect(() => { void startNight(); }, []);
  return null;
}
