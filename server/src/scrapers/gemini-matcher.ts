import { GoogleGenAI } from '@google/genai';
import { Logger } from '@nestjs/common';
import { CreateFacilityParams } from 'src/facilities/facilities.service';
import { GeminiRetryOptions, withGeminiRetry } from './gemini-retry';

export interface FacilityMatcher {
  areSameFacility(
    first: CreateFacilityParams,
    second: CreateFacilityParams,
  ): Promise<boolean>;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const FACILITY_COMPARISON_SYSTEM_PROMPT = `Jesteś asystentem odpowiedzialnym za deduplikację bazy obiektów sportowych w Polsce.
Twoim zadaniem jest porównanie dwóch opisów obiektów sportowych pochodzących z różnych źródeł (np. MultiSport i Medicover Sport) oraz ocena, czy dotyczą one dokładnie tego samego fizycznego obiektu / klubu sportowego.

Zasady oceny:
1. Odpowiedz TAK, jeśli oba wpisy dotyczą tego samego obiektu sportowego, nawet jeśli:
   - nazwa jednego z nich zawiera nazwę miasta, dzielnicy, ulicy lub słowa typu "Klub Fitness", "Siłownia", "Studio", "Centrum Sportowe", a drugiego nie;
   - występują drobne różnice w zapisie adresu (np. powtórzony numer budynku w nazwie ulicy, skróty "ul.", "al.", "os.", brak numeru lokalu lub kodu pocztowego);
   - współrzędne geograficzne nieznacznie się różnią;
   - jeden z wpisów ma mniej szczegółowych danych (np. brak telefonu, strony WWW lub listy usług).
2. Odpowiedz NIE, jeśli:
   - to dwie różne marki, sieci lub niezależne kluby sportowe, nawet jeśli znajdują się pod tym samym adresem lub w tej samej galerii handlowej (np. "Fitness Platinum" i "CityFit");
   - to dwa różne oddziały tej samej sieci pod różnymi adresami;
   - nie ma wystarczających podstaw, by uznać je za ten sam obiekt.

Odpowiedz WYŁĄCZNIE jednym słowem: TAK lub NIE. Bez żadnego dodatkowego tekstu, wyjaśnień ani znaków interpunkcyjnych.`;

export interface GeminiMatcherOptions {
  apiKey?: string;
  model?: string;
  client?: GoogleGenAI;
  retryOptions?: GeminiRetryOptions;
}

export class GeminiMatcher implements FacilityMatcher {
  private static instance: GeminiMatcher;
  private readonly logger = new Logger(GeminiMatcher.name);
  private client: GoogleGenAI | null;
  private readonly apiKey?: string;
  private readonly model: string;
  private readonly retryOptions?: GeminiRetryOptions;

  constructor(options: GeminiMatcherOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
    this.model =
      options.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL;
    this.client = options.client ?? null;
    this.retryOptions = options.retryOptions;
  }

  static getInstance(): GeminiMatcher {
    if (!GeminiMatcher.instance) {
      GeminiMatcher.instance = new GeminiMatcher();
    }
    return GeminiMatcher.instance;
  }

  private getClient(): GoogleGenAI {
    if (!this.client) {
      const apiKey = this.apiKey ?? process.env.GEMINI_API_KEY;
      if (!apiKey) {
        throw new Error(
          'GEMINI_API_KEY environment variable is required for GeminiMatcher',
        );
      }
      this.client = new GoogleGenAI({ apiKey });
    }
    return this.client;
  }

  formatFacility(facility: CreateFacilityParams): string {
    const addressParts = [
      [facility.streetName, facility.streetNumber].filter(Boolean).join(' '),
      facility.flatNumber ? `lok. ${facility.flatNumber}` : '',
      [facility.postalCode, facility.city].filter(Boolean).join(' '),
      facility.district ? `(${facility.district})` : '',
    ].filter(Boolean);

    const lines: string[] = [
      `Nazwa: ${facility.name || 'brak'}`,
      `Adres: ${addressParts.length ? addressParts.join(', ') : 'brak'}`,
      `Współrzędne: ${facility.location.lat}, ${facility.location.lng}`,
    ];

    if (facility.phone) {
      lines.push(`Telefon: ${facility.phone}`);
    }
    if (facility.website) {
      lines.push(`Strona WWW: ${facility.website}`);
    }
    if (facility.email) {
      lines.push(`Email: ${facility.email}`);
    }
    if (facility.serviceTypes?.length) {
      lines.push(`Usługi: ${facility.serviceTypes.join(', ')}`);
    }

    return lines.join('\n');
  }

  parseYesNoResponse(text: string | undefined): boolean {
    const normalized = (text ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-ZĄĆĘŁŃÓŚŹŻ]/g, '');

    if (normalized === 'TAK' || normalized === 'YES') {
      return true;
    }
    if (normalized === 'NIE' || normalized === 'NO') {
      return false;
    }

    this.logger.warn(
      `Unexpected Gemini response when comparing facilities: "${text ?? ''}". Defaulting to false.`,
    );
    return false;
  }

  async areSameFacility(
    first: CreateFacilityParams,
    second: CreateFacilityParams,
  ): Promise<boolean> {
    const client = this.getClient();
    const prompt = `Obiekt 1:\n${this.formatFacility(first)}\n\nObiekt 2:\n${this.formatFacility(second)}\n\nCzy to ten sam obiekt sportowy?`;

    const response = await withGeminiRetry(
      () =>
        client.models.generateContent({
          model: this.model,
          contents: prompt,
          config: {
            systemInstruction: FACILITY_COMPARISON_SYSTEM_PROMPT,
            temperature: 0,
          },
        }),
      this.retryOptions,
    );

    return this.parseYesNoResponse(response.text);
  }
}
