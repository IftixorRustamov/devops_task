# Lokal GitLab’da CI/CD va deploy

Loyiha bitta noutbukda ishlaydigan **GitLab CE** ga joylanadi. **GitLab Runner** pipeline’ni
bajaradi va har bir `main` push’dan keyin stack’ni `http://localhost:8000` da yangilaydi.

```
 macOS ── Colima VM (Docker) ─────────────────────────────────────────────────────┐
 │  gitlab (CE)  :8929  ◄── git push                                               │
 │  gitlab-runner ── docker.sock ──► job konteynerlari ──► docker compose          │
 │                                     ├─ stack-test: crystal-ci-<id>  :8100 (vaqtinchalik)
 │                                     └─ deploy-local: crystal         :8000 (doimiy)
 └──────────────────────────────────────────────────────────────────────────────────┘
```

## Talablar

| Vosita | Izoh |
| --- | --- |
| Colima + Docker CLI | `brew install colima docker docker-compose docker-buildx` |
| Colima VM | kamida 6 GB RAM: `colima start --cpu 4 --memory 6 --disk 60` |
| Bo‘sh joy | ~15 GB (GitLab obrazi ~3 GB + ma’lumotlar + stack obrazlari) |

GitLab 8 GB’li noutbuk uchun yengillashtirilgan: Puma bitta jarayonda, Sidekiq 5 oqim,
Prometheus, Registry, Pages va KAS o‘chirilgan (`gitlab/compose.yaml`).

## Birinchi sozlash

```sh
colima start --cpu 4 --memory 6 --disk 60
./gitlab/setup.sh                       # GitLab + runner, loyiha, runner ro‘yxatdan o‘tishi
git remote add gitlab http://localhost:8929/root/crystal-logistics.git
git push gitlab main                    # pipeline avtomatik boshlanadi
```

`setup.sh` qiladigan ishlar:

1. `gitlab/.env` ga tasodifiy root parolini yozadi (git’ga kirmaydi).
2. `gitlab` va `gitlab-runner` konteynerlarini ko‘taradi, GitLab tayyor bo‘lishini kutadi.
3. root uchun API token yaratadi (`gitlab/.env` dagi `GITLAB_TOKEN`).
4. `root/crystal-logistics` loyihasini yaratadi.
5. Loyiha runner’ini yaratib, uni docker executor bilan ro‘yxatdan o‘tkazadi.

Kirish: <http://localhost:8929>, login `root`, parol `gitlab/.env` dagi `GITLAB_ROOT_PASSWORD`.

## Pipeline (`.gitlab-ci.yml`)

| Bosqich | Job | Nima qiladi |
| --- | --- | --- |
| `test` | `unit-tests: [3.9]`, `unit-tests: [3.13]` | `python -m unittest` (SQLite + xotiradagi shina) |
| `stack` | `stack-test` | compose tekshiruvi, obraz ichida testlar, stack’ni `:8100` da ko‘tarish, smoke va resilience testlar, keyin o‘chirish. `stack.log` artefakt |
| `deploy` | `deploy-local` | faqat `main`: kodni `/srv/crystal` ga ko‘chiradi, `docker compose up --build --wait`, health tekshiruvi. GitLab’da **Operate → Environments → local** |

Runner sozlamasi: docker executor, hostning `docker.sock`i, `network_mode = host` (job
`localhost:8000/8100` ni ko‘radi), `/builds` va `/srv/crystal` host bilan bir xil yo‘lda ulangan —
shu sababli compose’dagi `./gateway/...` bind mount’lari host Docker’ida ham to‘g‘ri topiladi.

Deploy qilingan stack’ning parollari: birinchi deploy `.env.example`dan `.env` yaratadi. Ularni
almashtirish uchun **Settings → CI/CD → Variables** ga (masked) `CRYSTAL_JWT_SECRET`,
`CRYSTAL_ADMIN_PASSWORD` va h.k. qo‘shing — muhit o‘zgaruvchilari `.env`dan ustun turadi.

## Namoyish

```sh
open http://localhost:8929/root/crystal-logistics/-/pipelines   # pipeline
open http://localhost:8000                                       # deploy qilingan ilova (admin / admin_dev_password)
docker compose -p crystal ps                                     # ishlayotgan konteynerlar
```

## Boshqarish

```sh
docker compose -f gitlab/compose.yaml stop      # GitLab’ni to‘xtatish (RAM bo‘shaydi)
docker compose -f gitlab/compose.yaml start
docker compose -p crystal down                  # deploy qilingan stack’ni to‘xtatish
colima stop                                     # hammasini to‘xtatish
```

`docker compose -f gitlab/compose.yaml down --volumes` GitLab’ning barcha ma’lumotlarini
(loyiha, pipeline tarixi) o‘chiradi.
