# Tiberius

One place for your smart home. Tiberius brings Shelly, Tuya, Matter, Reolink, UniFi, HomePod and more together, so you can see, control and automate them from a computer, a phone or a screen on the wall. It runs on your own server.

<a href="docs/src/assets/showcase-dark.webp"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/showcase-dark.webp"><img alt="Home: weather, lights, blinds, music, heating, a camera and a vacuum on one page" src="docs/src/assets/showcase-light.webp"></picture></a>

## Features

- **[17 integrations](https://claudeailab.github.io/Tiberius/integrations/):** Shelly, Tuya, Roborock, Matter, MQTT, Reolink, UniFi, HomePod and more
- **Local first:** devices are controlled on your own network wherever they allow it
- **Dashboards:** drag cards into place and open them on any wall screen
- **Floorplans:** your devices on a picture of each floor
- **Flows and scenes:** automations drawn as cards, without code
- **Live cameras:** Reolink, Frigate, Tuya and any camera with an RTSP address
- **On your iPhone:** works like an app, with notifications and arriving and leaving
- **Users:** local or Microsoft 365 sign-in, groups, and a log of every change

With AI connected:

- ✨ **Build by asking:** describe a flow, scene or dashboard, and it is made for you
- ✨ **Your home in 3D:** a floorplan drawn from a simple sketch
- ✨ **Voice:** ask Tiberius or an Echo Dot and hear the answer

✨ needs the [Anthropic](https://claudeailab.github.io/Tiberius/integrations/anthropic/) or [OpenAI](https://claudeailab.github.io/Tiberius/integrations/openai/) integration, with your own Claude or ChatGPT plan. Voice also needs a free [ElevenLabs](https://claudeailab.github.io/Tiberius/integrations/elevenlabs/) account. Everything else works without them.

✨ Your home in 3D, drawn by AI from a simple sketch, with every device where it is:

<a href="docs/src/assets/floorplan-villa-dark.webp"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/floorplan-villa-dark.webp"><img alt="A villa in 3D seen from above, with its lights on and every device in its place" src="docs/src/assets/floorplan-villa-light.webp"></picture></a>

<table>
<tr><th>Floorplans</th><th>Wall screen</th></tr>
<tr>
<td width="50%"><a href="docs/src/assets/floorplan-dark.webp"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/floorplan-dark.webp"><img alt="Devices on a floorplan" src="docs/src/assets/floorplan-light.webp"></picture></a></td>
<td width="50%"><a href="docs/src/assets/wall-dashboard-dark.webp"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/wall-dashboard-dark.webp"><img alt="A dashboard on a wall screen" src="docs/src/assets/wall-dashboard-light.webp"></picture></a></td>
</tr>
</table>

**[See every page in the gallery](https://claudeailab.github.io/Tiberius/gallery/)**

## Get started

You need Docker on a Linux server and a MySQL or MariaDB database. Add this to your `docker-compose.yml`.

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
      TIBERIUS_ENCRYPTION_KEY: token
      TIBERIUS_ADMIN_USERNAME: admin
      TIBERIUS_ADMIN_PASSWORD: password
```

Then run `docker compose up -d` and open `http://your-server:8028`.

**[Read the documentation](https://claudeailab.github.io/Tiberius/)** for every integration, guide and setting.
