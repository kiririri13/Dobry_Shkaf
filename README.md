# Добрый шкаф

Платформа для безвозмездной передачи и обмена вещами. Здесь можно опубликовать объявление, договориться о передаче в чате и найти пункт приема на карте. В личном профиле отображается вклад в экологию.

## Устройство проекта

- `Backend/` — API на Spring Boot, PostgreSQL и сервисы для локальной разработки. [Документация бэкенда](Backend/README.md)
- `Frontend/` — интерфейс на Next.js. [Документация фронтенда](Frontend/README.md)

## Локальный запуск

Понадобятся Java 21 или новее, Node.js 20.9 или новее и запущенный Docker с Compose.

1. В первом терминале запустите бэкенд.

   ```bash
   cd Backend
   ./mvnw spring-boot:run
   ```

   В Windows используйте `mvnw.cmd` вместо `mvnw`.

2. Во втором терминале из корня репозитория запустите фронтенд.

   ```bash
   cd Frontend
   npm ci
   npm run dev
   ```

3. Откройте [сайт на localhost:3000](http://localhost:3000). Описание API доступно в [Swagger](http://localhost:8080/swagger-ui.html), а тестовые письма — в [Mailpit](http://localhost:8025).

Для работы карты задайте `NEXT_PUBLIC_YANDEX_MAPS_API_KEY` в `Frontend/.env`. [Настройка Яндекс Карт](Frontend/README.md)
