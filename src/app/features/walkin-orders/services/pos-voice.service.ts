import { Injectable } from '@angular/core';
import { PosProduct } from '../models/pos.models';

export interface VoiceAddResult {
  transcript: string;
  matchedProduct?: PosProduct;
  quantity: number;
  error?: string;
}

const NUMBER_WORDS: Record<string, number> = {
  ek: 1, one: 1, एक: 1,
  do: 2, two: 2, दोन: 2, दो: 2,
  teen: 3, three: 3, तीन: 3,
  char: 4, four: 4, चार: 4,
  paanch: 5, panch: 5, five: 5, पाच: 5, पांच: 5,
  che: 6, six: 6, सहा: 6, छह: 6,
  saat: 7, seven: 7, सात: 7,
  aath: 8, eight: 8, आठ: 8,
  nau: 9, nine: 9, नऊ: 9, नौ: 9,
  das: 10, ten: 10, दहा: 10, दस: 10,
  aadha: 0.5, adha: 0.5, half: 0.5, अर्धा: 0.5, आधा: 0.5,
  paav: 0.25, pav: 0.25, पाव: 0.25,
};

// Common Hindi/Marathi aliases for Indian kirana/sabji items
const LOCAL_ALIASES: Record<string, string[]> = {
  potato: ['aloo', 'aalu', 'batata', 'आलू', 'बटाटा'],
  tomato: ['tamatar', 'टमाटर', 'टोमॅटो'],
  onion: ['pyaj', 'pyaaz', 'kanda', 'प्याज', 'कांदा'],
  milk: ['dudh', 'doodh', 'दूध'],
  sugar: ['chini', 'shakkar', 'sakhar', 'चीनी', 'साखर'],
  rice: ['chawal', 'tandul', 'चावल', 'तांदूळ'],
  tea: ['chai', 'chaha', 'चाय', 'चहा'],
  oil: ['tel', 'तेल'],
  salt: ['namak', 'mith', 'नमक', 'मीठ'],
  curd: ['dahi', 'दही'],
  bread: ['pav', 'paav', 'ब्रेड', 'पाव'],
  egg: ['anda', 'ande', 'अंडा', 'अंडी'],
};

@Injectable({ providedIn: 'root' })
export class PosVoiceService {
  get isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  }

  listenAndParse(products: PosProduct[], lang: 'en-IN' | 'hi-IN' | 'mr-IN' = 'en-IN'): Promise<VoiceAddResult> {
    if (!this.isSupported) {
      return Promise.resolve({
        transcript: '',
        quantity: 1,
        error: 'Voice input not supported in this browser.',
      });
    }

    const RecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    return new Promise((resolve) => {
      try {
        const rec = new RecognitionCtor();
        rec.lang = lang;
        rec.interimResults = false;
        rec.maxAlternatives = 1;

        rec.onresult = (event: any) => {
          const transcript = String(event?.results?.[0]?.[0]?.transcript || '').trim();
          resolve(this.parseTranscript(transcript, products));
        };

        rec.onerror = (event: any) => {
          resolve({
            transcript: '',
            quantity: 1,
            error: event?.error === 'not-allowed' ? 'Microphone permission denied.' : 'Could not hear clearly. Try again.',
          });
        };

        rec.start();
      } catch {
        resolve({ transcript: '', quantity: 1, error: 'Unable to start microphone.' });
      }
    });
  }

  parseTranscript(transcript: string, products: PosProduct[]): VoiceAddResult {
    const clean = transcript.toLowerCase().trim();
    if (!clean) {
      return { transcript, quantity: 1, error: 'Empty voice command.' };
    }

    const tokens = clean.split(/\s+/);
    let quantity = 1;

    // Extract leading numeric or word quantity (e.g. "2 kilo aloo", "500 gram paneer", "ek dudh")
    const numMatch = clean.match(/\b(\d+(?:\.\d+)?)\b/);
    if (numMatch) {
      const val = Number(numMatch[1]);
      if (val > 0) {
        quantity = /\b(g|gm|gram|grams|ग्राम|ml)\b/.test(clean) && val >= 50 ? Number((val / 1000).toFixed(3)) : val;
      }
    } else {
      for (const t of tokens) {
        if (NUMBER_WORDS[t] !== undefined) {
          quantity = NUMBER_WORDS[t];
          break;
        }
      }
    }

    // Score products against transcript + local Hindi/Marathi aliases
    let bestProduct: PosProduct | undefined;
    let bestScore = 0;

    for (const prod of products) {
      const nameLower = prod.name.toLowerCase();
      let score = 0;

      if (clean.includes(nameLower)) score += 10;

      const nameWords = nameLower.split(/\s+/).filter((w) => w.length >= 3);
      for (const nw of nameWords) {
        if (clean.includes(nw)) score += 4;
        for (const [eng, aliases] of Object.entries(LOCAL_ALIASES)) {
          if (nw.includes(eng) && aliases.some((a) => clean.includes(a))) {
            score += 6;
          }
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestProduct = prod;
      }
    }

    return {
      transcript,
      matchedProduct: bestScore > 0 ? bestProduct : undefined,
      quantity,
      error: bestScore === 0 ? `No item matched "${transcript}".` : undefined,
    };
  }
}
