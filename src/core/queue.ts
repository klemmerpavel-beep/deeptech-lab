/**
 * Очередь фоновых задач (NFR-14, файл №2 §14).
 *
 * Распознавание и разбор занимают секунды — держать на них обработчик
 * входящего сообщения нельзя. Требования, которые реализованы здесь:
 * повторные попытки с нарастающей паузой, конечное состояние у каждой задачи
 * (исчерпав попытки, она переходит в ошибку и пользователь получает сообщение),
 * и отсутствие тихих потерь.
 *
 * Задачи выполняются последовательно: при одном пользователе параллелизм не
 * нужен, а последовательность делает поведение предсказуемым.
 */

export interface QueueOptions {
  maxAttempts: number;
  /** Базовая пауза в миллисекундах; растёт вдвое с каждой попыткой. */
  baseDelayMs: number;
  onError: (error: unknown, attempt: number, willRetry: boolean) => void;
}

interface Task {
  run: () => Promise<void>;
  onFinalFailure: (error: unknown) => Promise<void> | void;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class TaskQueue {
  private readonly tasks: Task[] = [];
  private draining = false;

  constructor(private readonly options: QueueOptions) {}

  push(task: Task): void {
    this.tasks.push(task);
    void this.drain();
  }

  /** Количество задач в очереди — используется тестами и диагностикой. */
  get size(): number {
    return this.tasks.length;
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.tasks.length > 0) {
        const task = this.tasks.shift() as Task;
        await this.runWithRetries(task);
      }
    } finally {
      this.draining = false;
    }
  }

  private async runWithRetries(task: Task): Promise<void> {
    const { maxAttempts, baseDelayMs, onError } = this.options;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await task.run();
        return;
      } catch (error) {
        lastError = error;
        const willRetry = attempt < maxAttempts;
        onError(error, attempt, willRetry);
        if (willRetry) await sleep(baseDelayMs * 2 ** (attempt - 1));
      }
    }

    // Конечное состояние: задача не потерялась молча.
    try {
      await task.onFinalFailure(lastError);
    } catch (error) {
      onError(error, maxAttempts, false);
    }
  }
}
