import type { OperationKind } from './types.ts';

/**
 * Стартовый справочник категорий (файл №1 §8). Пользователь может
 * переименовывать, архивировать и дополнять его — но категоризация всегда
 * выбирает только из существующих категорий, иначе рассыпается сравнение
 * периодов (файл №2 §8).
 */
export interface SeedCategory {
  id: string;
  name: string;
  kind: OperationKind;
  /** Подсказки разборщику: типичные магазины и слова этой категории. */
  hints: string;
}

export const SEED_CATEGORIES: SeedCategory[] = [
  { id: 'groceries', name: 'Продукты', kind: 'expense', hints: 'супермаркет, магазин у дома, овощи, молоко, Пятёрочка, Магнит, Лента, ВкусВилл' },
  { id: 'dining', name: 'Кафе и рестораны', kind: 'expense', hints: 'кофе, обед, ужин, бар, доставка еды, столовая, кофейня' },
  { id: 'transport', name: 'Транспорт', kind: 'expense', hints: 'метро, автобус, такси, каршеринг, самокат, проездной' },
  { id: 'car', name: 'Автомобиль', kind: 'expense', hints: 'бензин, заправка, парковка, мойка, шиномонтаж, ОСАГО, запчасти' },
  { id: 'housing', name: 'Жильё и коммунальные', kind: 'expense', hints: 'аренда, квартплата, ЖКХ, электричество, вода, ипотека' },
  { id: 'telecom', name: 'Связь и интернет', kind: 'expense', hints: 'мобильная связь, интернет, оператор, роуминг' },
  { id: 'subscriptions', name: 'Подписки и сервисы', kind: 'expense', hints: 'подписка, музыка, кино, облако, хостинг, ежемесячный платёж за сервис' },
  { id: 'health', name: 'Здоровье и аптека', kind: 'expense', hints: 'аптека, врач, анализы, стоматолог, лекарства, клиника' },
  { id: 'clothing', name: 'Одежда и обувь', kind: 'expense', hints: 'одежда, обувь, куртка, кроссовки, магазин одежды' },
  { id: 'household', name: 'Дом и быт', kind: 'expense', hints: 'бытовая химия, посуда, мебель, ремонт, инструменты, хозтовары' },
  { id: 'beauty', name: 'Красота и уход', kind: 'expense', hints: 'парикмахерская, косметика, салон, маникюр, барбершоп' },
  { id: 'entertainment', name: 'Развлечения', kind: 'expense', hints: 'кино, концерт, книги, игры, музей, бар с друзьями' },
  { id: 'education', name: 'Образование', kind: 'expense', hints: 'курсы, обучение, книги по учёбе, репетитор, вебинар' },
  { id: 'sport', name: 'Спорт', kind: 'expense', hints: 'зал, абонемент, бассейн, тренер, спортинвентарь' },
  { id: 'travel', name: 'Путешествия', kind: 'expense', hints: 'билеты, отель, виза, экскурсия, страховка путешественника' },
  { id: 'gifts', name: 'Подарки', kind: 'expense', hints: 'подарок, цветы, сувенир, день рождения' },
  { id: 'kids', name: 'Дети', kind: 'expense', hints: 'садик, школа, игрушки, детская одежда, кружки' },
  { id: 'other_expense', name: 'Прочее', kind: 'expense', hints: 'всё, что не подходит ни к одной другой категории расходов' },

  { id: 'salary', name: 'Зарплата', kind: 'income', hints: 'зарплата, аванс, оклад, премия' },
  { id: 'side_income', name: 'Подработка', kind: 'income', hints: 'подработка, фриланс, гонорар, halturа, проект' },
  { id: 'refund', name: 'Возврат', kind: 'income', hints: 'возврат, кэшбэк, компенсация, вернули деньги' },
  { id: 'gift_income', name: 'Подарок', kind: 'income', hints: 'подарили деньги, денежный подарок' },
  { id: 'other_income', name: 'Прочее', kind: 'income', hints: 'всё, что не подходит ни к одной другой категории доходов' },
];

export function seedHints(id: string): string {
  return SEED_CATEGORIES.find((category) => category.id === id)?.hints ?? '';
}
