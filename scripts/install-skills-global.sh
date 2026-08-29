#!/usr/bin/env bash
# Ставит используемый набор скиллов в user-level (~/.claude/skills),
# т.е. они доступны во ВСЕХ проектах, а не только в этом репозитории.
#
# Запуск:  bash scripts/install-skills-global.sh
#
# В эфемерных контейнерах (Claude Code on the web) user-level каталог
# не переживает пересоздание контейнера — скрипт нужно прогонять заново,
# либо загрузить скиллы в аккаунт claude.ai (Settings -> Capabilities -> Skills),
# тогда они синхронизируются в каждую сессию автоматически.
set -euo pipefail

AGENT="${AGENT:-claude-code}"

add() { # add <repo-url> <skill>
  echo "==> $2"
  npx --yes skills add "$1" --global --agent "$AGENT" --skill "$2" -y
}

GSAP=https://github.com/greensock/gsap-skills
POCOCK=https://github.com/mattpocock/skills

for s in gsap-core gsap-timeline gsap-scrolltrigger gsap-plugins \
         gsap-react gsap-frameworks gsap-utils gsap-performance; do
  add "$GSAP" "$s"
done

# grill-me — только ручной вызов (/grill-me); его тело делегирует в grilling,
# поэтому grilling обязателен, иначе команда не работает.
for s in grill-me grilling; do
  add "$POCOCK" "$s"
done

echo
echo "Готово. Установлено в ~/.claude/skills — доступно во всех проектах."
echo "Перезапустите сессию, чтобы агент подхватил новые скиллы."
