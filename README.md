# Tiberius

One place for your smart home. Tiberius connects the devices and services you already have, whatever their brand, and lets you see, control and automate them from a computer, a phone or a screen on the wall. It runs on your own server.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/home-dark.webp">
  <img alt="Home: the weather, lights, power and a card for each room" src="docs/src/assets/home-light.webp">
</picture>

## Features

- **Every brand together:** Shelly, Tuya, Roborock, Matter, MQTT, Reolink, UniFi, HomePod and more
- **Local first:** devices are controlled on your own network wherever they allow it
- **Dashboards:** drag cards into place and open them on any wall screen
- **Floorplan:** your devices on a picture of your home, switched with a press
- **Flows and scenes:** automations drawn as cards, without code
- **AI:** describe a flow, scene or dashboard, and Claude or ChatGPT builds it
- **Live cameras:** Reolink, Frigate, Tuya and any camera with an RTSP address
- **On your iPhone:** works like an app, with notifications and arriving and leaving
- **Users:** local or Microsoft 365 sign-in, groups, and a log of every change

| Floorplan | Wall screen |
|:--:|:--:|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/floorplan-dark.webp"><img alt="Devices on a floorplan" src="docs/src/assets/floorplan-light.webp"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/wall-dashboard-dark.webp"><img alt="A dashboard on a wall screen" src="docs/src/assets/wall-dashboard-light.webp"></picture> |

## Get started

You need Docker on a Linux server and an empty MySQL or MariaDB database.

```yaml
services:
  tiberius:
    image: ghcr.io/claudeailab/tiberius
    container_name: tiberius
    restart: unless-stopped
    network_mode: host
    environment:
      TIBERIUS_DB_HOST: 192.0.2.5
      TIBERIUS_DB_NAME: tiberius
      TIBERIUS_DB_USER: username
      TIBERIUS_DB_PASSWORD: password
      TIBERIUS_ENCRYPTION_KEY: token   # openssl rand -hex 32
      TIBERIUS_ADMIN_USERNAME: admin
      TIBERIUS_ADMIN_PASSWORD: password
```

Save it as `docker-compose.yml`, fill in your own values, run `docker compose up -d`, and open `http://your-server:8028`.

**[Read the documentation](https://claudeailab.github.io/Tiberius/)** for every integration, guide and setting.
