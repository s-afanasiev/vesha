# Edge-зона: статика и TLS

Первый из двух серверов режима «Эконом». На нём нет Node и Postgres — только
Caddy и файлы. Это значит, что зона не может упасть из-за приложения и её можно
пересоздать из этого каталога за пару минут.

## Что делает

- ставит Caddy из официального репозитория;
- настраивает `/srv/vesha/www` и заглушку `landing/index.html`;
- пишет `/etc/caddy/Caddyfile` из шаблона (домен и email подставляются);
- для домена второго уровня добавляет `www` → apex (301);
- открывает 22 / 80 / 443 в UFW, включает fail2ban;
- включает и перезапускает `caddy`.

Чего **не** делает: не трогает `sshd_config`, не меняет пароли, не создаёт
пользователей. Это осознанно — ошибка в SSH-конфиге запирает снаружи.

## Требования

- Ubuntu 22.04 / 24.04, свежая, доступ по SSH от root или sudo-пользователя.
- A-запись домена уже указывает на этот сервер (иначе Let's Encrypt не выпустит
  сертификат; Caddy будет ретраить, но сайт не поднимется).
- Открыты 80 и 443 на стороне провайдера.

## Первый запуск

Из Git Bash (в Windows — `C:\Program Files\Git\bin\bash.exe`):

```bash
cd /c/CODE/vesha/deploy/edge

HOST=203.0.113.10 \
SSH_KEY=/c/CODE/.secrets/vesha-edge.key \
DOMAIN=vesha.pro \
./bootstrap.sh
```

`EMAIL` необязателен. Если задать — Caddy будет отправлять туда уведомления
Let's Encrypt. Домен `example.com` и подобные Let's Encrypt отклоняет с
`invalidContact`, поэтому по умолчанию email не задаётся вовсе.

Не запускайте на apex-домене, который уже указывает на другой сервер: смена
A-записи уронит текущий сайт на время выпуска сертификата. Сначала тестовый
субдомен, потом переключение.

Проверка:

```bash
curl -sS https://vesha.pro/healthz   # ok
curl -sSI https://vesha.pro/         # 200 + Strict-Transport-Security
curl -sSI https://www.vesha.pro/     # 301 → https://vesha.pro/
```

## Публикация статики

```bash
cd /c/CODE/vesha/deploy/edge

HOST=203.0.113.10 SSH_KEY=/c/CODE/.secrets/vesha-edge.key \
./publish.sh /c/CODE/vesha/dist/showcase
```

Публикация атомарна в пределах разумного: каталог пересоздаётся целиком
(`rm -rf` + распаковка архива). Окно в несколько миллисекунд, когда файлов нет.

Второй аргумент — удалённый каталог, по умолчанию `/srv/vesha/www/landing`:

```bash
./publish.sh ./dist/lab /srv/vesha/www/projects/lab
```

## Раскладка на сервере

```
/srv/vesha/www/
  landing/            # vesha.pro
  projects/<id>/      # статические showcase-проекты (появятся позже)
```

## Текущий сервер

| | |
|---|---|
| IP | `194.5.79.153` |
| Домен | `vesha.pro`, `www.vesha.pro` → 301 |
| Пользователь | `root`, ключ `~/.ssh/id_ed25519` |
| Состояние | Caddy + заглушка, HTTPS от Let's Encrypt |

На машине уже жил `/opt/insight-telegram-bot` (пользователь `bot`) — его не
трогаем, порты 80/443 ему не нужны.

## Яндекс.Метрика

Сниппет счётчика `114791227` лежит в `deploy/edge/metrika.html` и один раз
подставляется перед `</head>` во все HTML-страницы `dist/landing` при
`npm run build:landing` (см. `scripts/build-landing.mjs`). Шаблоны
`landing/index.html` и `landing/404.html` уже содержат его — повторной вставки
не происходит. Менять код счётчика нужно в `metrika.html`.

Страховки от потери счётчика:

- `npm run landing:check` и CI (`.github/workflows/landing.yml`) проверяют,
  что на каждой HTML-странице `dist/landing` ровно один блок счётчика;
- `publish.sh` перед отправкой проверяет счётчик во всех HTML и **отменяет**
  публикацию, если его нет (публикация пересоздаёт каталог целиком).

## Состав витрин

`deploy/edge/portfolio.json` — явный список витрин, опубликованных на
`vesha.pro`. `build-landing.mjs` берёт его за основу, поэтому состав не
зависит от того, осталась ли на какой-то странице ссылка на витрину.
Список должен совпадать с `portfolio` в `build.json` на сервере — это
проверяет `npm run landing:check`.

Источники витрин лежат в `public/experiments/<id>/`; при сборке ссылки
`/experiments/<id>/` переписываются в `/portfolio/<id>/`.

## Что дальше

- Когда появится `dist/showcase` из `npm run build:profile -- showcase`,
  `publish.sh` заменит заглушку настоящей витриной.
- Динамические проекты на этот сервер не ставятся: у них будет своя зона
  со своим Caddy и своим субдоменом (см. `docs/portfolio-structure.md`, §8).
- Если понадобится проксировать приложение через edge — это отдельное решение
  и отдельный конфиг; сейчас edge намеренно ничего не проксирует.
