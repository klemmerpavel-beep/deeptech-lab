import type { SpeechToText } from './ports.ts';

/**
 * Распознавание речи через Whisper-совместимый HTTP API (NFR-10).
 * Anthropic не принимает аудио, поэтому речь — отдельный провайдер за тем же
 * абстрактным слоем: смена сервиса не затрагивает бизнес-логику.
 *
 * Если провайдер не настроен, шлюз отдаёт null и бот честно сообщает
 * пользователю, что голосовые пока не принимает.
 */
export class WhisperCompatibleSpeech implements SpeechToText {
  constructor(
    private readonly url: string,
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  async transcribe(audio: Uint8Array, filename: string): Promise<string> {
    const form = new FormData();
    // Uint8Array напрямую в Blob класть нельзя без копии буфера нужного типа.
    form.append('file', new Blob([new Uint8Array(audio)]), filename);
    form.append('model', this.model);
    form.append('language', 'ru');

    const response = await fetch(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: form,
    });

    if (!response.ok) {
      const details = await response.text().catch(() => '');
      throw new Error(`Распознавание речи вернуло ${response.status}: ${details.slice(0, 200)}`);
    }

    const payload = (await response.json()) as { text?: string };
    const text = payload.text?.trim();
    if (!text) throw new Error('Распознавание речи вернуло пустой текст');
    return text;
  }
}
