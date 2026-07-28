import Anthropic from '@anthropic-ai/sdk';

import { seedHints } from '../domain/categories.ts';
import type { ParseContext, ParseResult, TextParser } from './ports.ts';

/**
 * Разбор свободного текста в черновик операции.
 *
 * Схема намеренно обходится без null: вместо них — нулевая сумма и пустые
 * строки. Строгий JSON Schema требует перечислить все поля в `required`,
 * а sentinel-значения читаются проще, чем anyOf-обёртки над каждым полем.
 */
const PARSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['expense', 'income', 'unclear'],
      description:
        'expense — трата, income — поступление денег, unclear — сообщение не похоже на финансовую операцию.',
    },
    amount_minor: {
      type: 'integer',
      description:
        'Сумма в минорных единицах (копейках) целым числом: 350 рублей = 35000. 0, если сумму определить нельзя.',
    },
    amount_candidates: {
      type: 'array',
      items: { type: 'integer' },
      description:
        'Все числа из сообщения, которые могли бы быть суммой, в минорных единицах. Если однозначно только одно — массив из одного элемента.',
    },
    date: {
      type: 'string',
      description:
        'Дата операции в формате YYYY-MM-DD. Пустая строка, если дата в сообщении не указана явно.',
    },
    category_id: {
      type: 'string',
      description:
        'Идентификатор категории строго из предложенного списка. Пустая строка, если уверенно выбрать нельзя.',
    },
    category_candidates: {
      type: 'array',
      items: { type: 'string' },
      description:
        'От двух до трёх наиболее вероятных идентификаторов категорий, самый вероятный первым.',
    },
    merchant: {
      type: 'string',
      description: 'Название магазина или места. Пустая строка, если не упомянуто.',
    },
    description: {
      type: 'string',
      description: 'Краткое описание операции своими словами, до 60 символов.',
    },
    amount_confidence: {
      type: 'number',
      description: 'Уверенность в сумме от 0 до 1.',
    },
    category_confidence: {
      type: 'number',
      description: 'Уверенность в категории от 0 до 1.',
    },
  },
  required: [
    'kind',
    'amount_minor',
    'amount_candidates',
    'date',
    'category_id',
    'category_candidates',
    'merchant',
    'description',
    'amount_confidence',
    'category_confidence',
  ],
  additionalProperties: false,
};

interface RawParse {
  kind: 'expense' | 'income' | 'unclear';
  amount_minor: number;
  amount_candidates: number[];
  date: string;
  category_id: string;
  category_candidates: string[];
  merchant: string;
  description: string;
  amount_confidence: number;
  category_confidence: number;
}

function buildSystemPrompt(context: ParseContext): string {
  const expenseCategories = context.categories
    .filter((category) => category.kind === 'expense')
    .map((category) => `- ${category.id} — ${category.name}${seedHints(category.id) ? `: ${seedHints(category.id)}` : ''}`)
    .join('\n');

  const incomeCategories = context.categories
    .filter((category) => category.kind === 'income')
    .map((category) => `- ${category.id} — ${category.name}${seedHints(category.id) ? `: ${seedHints(category.id)}` : ''}`)
    .join('\n');

  const merchantRules = context.merchantHints.length
    ? context.merchantHints
        .map((hint) => `- «${hint.merchant}» → ${hint.categoryName}`)
        .join('\n')
    : '(пока пусто)';

  return `Ты разбираешь сообщения человека о его личных финансах на русском языке и превращаешь их в структурированную операцию.

Валюта одна: ${context.currency}. Суммы всегда возвращай в минорных единицах целым числом: 350 рублей = 35000, 1250,50 = 125050.

Сегодня ${context.today}. Относительные даты понимай от этого дня: «вчера», «в пятницу», «3 дня назад». Если дата не указана — верни пустую строку, подставлять сегодняшнюю не нужно.

Категории расходов:
${expenseCategories}

Категории доходов:
${incomeCategories}

Категорию выбирай СТРОГО из этих идентификаторов. Придумывать новые нельзя — стабильность справочника это условие того, что сравнение периодов вообще имеет смысл.

Уже подтверждённые пользователем соответствия «магазин → категория» — доверяй им в первую очередь:
${merchantRules}

Правила оценки уверенности:
- amount_confidence близко к 1, когда в сообщении ровно одно число и оно очевидно сумма; заметно ниже, когда чисел несколько или сумма подразумевается.
- category_confidence близко к 1, когда категория однозначна («кофе» → Кафе и рестораны); заметно ниже, когда сообщение допускает несколько прочтений («заказал доставку» — еда или товары?).
- Не завышай уверенность. Заниженная уверенность стоит одного лишнего вопроса, завышенная — молча испорченной аналитики.

Если сообщение вообще не о деньгах (вопрос, приветствие, произвольный текст) — верни kind = "unclear" и amount_minor = 0.`;
}

export class AnthropicTextParser implements TextParser {
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.client = new Anthropic({ apiKey });
  }

  async parse(text: string, context: ParseContext): Promise<ParseResult> {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 2048,
      system: buildSystemPrompt(context),
      // Ввод должен ощущаться мгновенным (US-01: ответ не позже 5 секунд).
      // Низкое усилие с включённым мышлением — рекомендованный способ снизить
      // латентность; отключать мышление на Opus 5 не следует.
      output_config: {
        effort: 'low',
        format: { type: 'json_schema', schema: PARSE_SCHEMA },
      },
      messages: [{ role: 'user', content: text }],
    });

    if (response.stop_reason === 'refusal') {
      throw new Error('Модель отказалась разбирать сообщение');
    }

    const textBlock = response.content.find((block) => block.type === 'text');
    if (!textBlock || textBlock.type !== 'text') {
      throw new Error('Разборщик вернул ответ без текста');
    }

    const raw = JSON.parse(textBlock.text) as RawParse;
    return normalize(raw, context);
  }
}

/**
 * Приводит ответ модели к доменному виду и защищается от значений, которых
 * в схеме быть не должно: несуществующей категории, отрицательной суммы,
 * уверенности вне диапазона.
 */
function normalize(raw: RawParse, context: ParseContext): ParseResult {
  const knownIds = new Set(context.categories.map((category) => category.id));
  const clamp = (value: number): number =>
    Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

  const amountMinor = Number.isInteger(raw.amount_minor) && raw.amount_minor > 0 ? raw.amount_minor : 0;

  const candidates = (Array.isArray(raw.amount_candidates) ? raw.amount_candidates : [])
    .filter((value) => Number.isInteger(value) && value > 0);
  const amountCandidates = [...new Set(amountMinor ? [amountMinor, ...candidates] : candidates)];

  return {
    kind: raw.kind === 'income' || raw.kind === 'expense' ? raw.kind : 'unclear',
    amountMinor,
    amountCandidates,
    date: typeof raw.date === 'string' ? raw.date.trim() : '',
    categoryId: knownIds.has(raw.category_id) ? raw.category_id : '',
    categoryCandidates: (Array.isArray(raw.category_candidates) ? raw.category_candidates : [])
      .filter((id) => knownIds.has(id))
      .slice(0, 3),
    merchant: typeof raw.merchant === 'string' ? raw.merchant.trim() : '',
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    amountConfidence: clamp(raw.amount_confidence),
    categoryConfidence: clamp(raw.category_confidence),
  };
}
