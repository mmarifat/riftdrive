# RiftDrive

A car dashboard for the Vgate iCar Pro 2S adapter. It shows live gauges, reads and clears fault codes, records trips and keeps track of servicing. The same app runs on an Android head unit and an iPhone. It works offline and has no account or server.

It was written for a 2006 Honda Jazz and has also been connected to a 2013 Honda Civic. Other petrol and diesel cars with a standard OBD2 socket are tested with simulated ones.

<p>
  <img src="docs/start.jpg" width="24%" alt="Start screen with the past seven days" />
  <img src="docs/drive.jpg" width="24%" alt="Speed, rev counter, coolant, battery and engine effort while driving" />
  <img src="docs/readings.jpg" width="24%" alt="Every live reading the car offers, each with a small chart" />
  <img src="docs/codes.jpg" width="24%" alt="A fault code in plain words, with what to check first" />
</p>
<p>
  <img src="docs/trip.jpg" width="24%" alt="One trip with its time by speed and its charts" />
  <img src="docs/statistics.jpg" width="24%" alt="Statistics for 30 days" />
  <img src="docs/care.jpg" width="24%" alt="Service intervals by distance and date" />
  <img src="docs/colours.jpg" width="24%" alt="The light and dark colour sets" />
</p>
<p>
  <img src="docs/head-unit.jpg" width="49%" alt="The driving screen on a head unit" />
  <img src="docs/head-unit-home.jpg" width="49%" alt="The home screen on a head unit, with the music that is playing" />
</p>

The car, trips, services, fault code and song in these pictures are made up.

## What it does

| Screen | What you get |
| --- | --- |
| Drive | Speed, with gauges, a speed chart, fuel use or your week beside it. Also a plot of engine speed against road speed, and every live reading your car offers. |
| Health | Fault codes in plain words with what to check first, the readings from the moment a code was stored, and the car's emissions self-tests. |
| Trips | Each drive with its charts, and statistics for 7 days, 30 days or 12 months: distance, fuel, cost, idling and hard braking. |
| Care | Service intervals by distance and date, the odometer, and fill-ups. |
| Setup | Your cars, units, fuel price, colours and backups, with help, safety, privacy and licences at the end. |
| Home | Android only, if you switch it on: the time or your speed, your apps and, while it plays, the music. |

**Speed warning.** Tap the sign on the Drive screen and pick a speed. When you go above it, RiftDrive turns red and says so or beeps. It cannot slow the car down.

**Speed in the windscreen.** On a phone, Setup can show the speed mirrored. Lay the phone under the windscreen at night and read the reflection.

**Checks.** Three tests under Health that only read from the car:

- Catalytic converter: compares both oxygen sensors for a minute with the engine warm.
- Battery while starting: shows how far the voltage drops when you start the engine.
- The engine's own test results: the measured values and limits behind the self-tests, if your car shares them.

**Who's driving.** Tap the logo to choose the driver's look, the car's shape and colour, and your name. There are eight colour sets, four dark and four light.

## What you need

- A Vgate iCar Pro 2S. Other ELM327 adapters may work but haven't been tried.
- An Android device with Android 6 or later and Android System WebView 88 or later, or an iPhone with iOS 15 or later.

## Install on the head unit

1. Download `riftdrive.apk` from this repository's Releases page, in the head unit's browser or onto a USB stick.
2. Open the file in the head unit's file manager. Android asks once for permission to install unknown apps.
3. Turn the ignition on, open RiftDrive and tap **Connect**. Allow location if Android asks: before Android 12, apps need it to find Bluetooth devices. RiftDrive does not read where you are.
4. Tap **Android-Vlink** under **Nearby, not paired yet**. RiftDrive pairs it and sends the PIN, so you don't need the head unit's Bluetooth screen, which often only accepts phones.

If you build the app yourself and the head unit has no USB port, put it and your computer on the same Wi-Fi or phone hotspot and run:

```bash
bun run share-apk
```

Open the address it prints in the head unit's browser. Only that one file is shared, and sharing stops after 30 minutes.

The app looks for that adapter each time it opens. While it isn't there, your trips, statistics, codes and servicing still work (on a head unit's home screen, under **Your car**), and after three minutes the screen can switch off as usual. After 10 minutes without an answer from the car the app lets go of the adapter, so it can fall asleep instead of draining the battery. Opening the app, tapping the screen or waking the head unit connects it again.

RiftDrive only pairs a device you tap. If pairing fails, unplug the adapter for 10 seconds and try again. If the head unit has its own Bluetooth PIN setting, change that to 1234.

If the adapter never appears, the head unit may not let apps use its Bluetooth. The Connect sheet also searches over Bluetooth LE, so try the adapter there.

These adapters have a fixed PIN and answer anyone nearby, so unplug yours when you park.

### Use it as the home screen

Under **Setup**, tap **Use RiftDrive as the home screen** and confirm Android's question. RiftDrive then opens when the head unit starts and when you press Home. The old home screen stays installed, and the same place in Setup switches back to it.

- Without the adapter it is only a home screen: the time, the music and your apps. **Your car** in the sidebar opens the saved trips, codes and services, and is where you connect. Drive, Health, Trips and Care come back by themselves once the adapter answers, and leave three minutes after it is gone.
- The home screen starts with shortcuts to your maps, music, phone and radio apps, if it recognises them. **All apps** lists the rest, and the pencil there lets you pick up to seven.
- The music appears while something plays, including what your phone sends over Bluetooth if the head unit reports it to Android. It goes away a minute after it stops. To see the song and cover, tap **Show song names** there or under Setup and give RiftDrive notification access. It does not read your notifications. While a phone is connected for music, the buttons control the phone, except when RiftDrive can see that an app on the head unit is playing. The name of a song from a phone shows only if the head unit's own Bluetooth app announces it. Each maker does that differently, so on Android 8 and older RiftDrive looks in that app's program file for the announcements it can make, and listens for them.
- Some head units lock their home screen. If Android keeps opening the old one, tap **Open home app settings** under Setup and pick RiftDrive there.
- It has been tried on one head unit so far, an 8227L with Android 6. Play, pause, next and previous work there. Whether song names show is not confirmed yet.

RiftDrive can't add Apple CarPlay or Android Auto. If your head unit has an app for either, it appears under **All apps**.

## Install on the iPhone

You need a Mac with Xcode and [Bun](https://bun.sh), a cable and an Apple ID.

1. On the iPhone, open Settings, Privacy & Security, and turn on Developer Mode. It appears after the phone has been connected to Xcode once.
2. Build and open the project:

   ```bash
   bun install
   bun run ios
   ```

3. In Xcode, select the **App** target, open **Signing & Capabilities**, choose your team, and change the bundle identifier to one of your own.
4. Choose your iPhone at the top of the window and press Run.
5. On the phone, trust the developer profile under Settings, General, VPN & Device Management.

With a free Apple ID the app stops opening after 7 days until you press Run again. Your records stay on the phone as long as you don't delete the app.

Don't pair the adapter in iPhone Settings. RiftDrive finds it by itself.

## Which car it is

When a car answers, the app asks for its VIN, the 17-character identity number. The VIN gives the make, often the year, and for Hondas the model, so a Jazz can appear as "2006 Honda Jazz". For most other makes you get "2007 Volkswagen" and can add the model under **Setup**.

Many cars from before about 2008 don't answer that request. The app then asks you to name the car once, and recognises it afterwards by the readings it offers. Two identical cars that both hide their VIN look the same to the app, so pick the right one under **Setup**.

Every car has its own trips, codes, servicing and fuel calibration. The app switches when you plug the adapter into another car.

## First drive

1. Set the odometer under **Care**, and mark the last service dates you know.
2. Under **Setup**, check the car's engine size and gearbox, and add your fuel price if you want costs. Many cars need the engine size for the fuel estimate. If the car does not send its VIN, type it under **Edit car** and RiftDrive fills in what it can read from it. The scale of the rev counter and its red zone are set there too.
3. Drive with the app on screen. In the background, trips stop recording on the iPhone and may stop on the head unit.
4. Fill the tank to the top twice, adding each fill-up under **Care**. If the app recorded at least 90% of the distance between them, it corrects its fuel estimates to match.

The adapter accepts one connection at a time, so disconnect on one device before connecting on the other. On an iPhone, leaving the app is enough.

## Clearing codes

Tap **Clear codes** and confirm. If the engine is running, the app shows what to do with the key: back one step so the engine stops, then forward until the dashboard lights come on, without starting. The connection drops while you do this. The app reconnects, clears the codes by itself and reads them again. It gives up after 5 minutes, so a forgotten request never clears anything later.

Some cars also clear with the engine running. **Try with the engine running** asks yours, only while it stands still. A copy of the codes is always saved first.

Clearing wipes every standard code at once; the command can't pick one. Faults that only the engine computer's own memory lists may stay. To tick off a single repair, tap **Mark as dealt with** on its code. It moves to a list of its own and leaves the count, but stays in the car until you clear all codes. If the car reports the fault again, the code moves back up with a note.

Clearing also resets the car's emissions self-tests, which take a few days of driving to finish. Don't do it just before an inspection.

## What it cannot do

- ABS, airbag and power steering faults use each maker's own protocol, which this adapter's standard commands don't reach. Most gearbox faults do show up, because the engine computer reports them.
- Older cars, the 2006 Jazz included, send only a few readings a second. The app reads engine speed most often and temperatures every few seconds.
- Fuel use is estimated from the air entering the engine, unless the car reports it. Diesels that don't report it show no fuel use.
- On CAN cars, most of them from 2008 on, **Read codes** also asks the engine computer for its own fault memory. It can hold faults that leave the warning light off and never reach the standard list. Some cars refuse to share it. The app then says that it read only the standard list. This part has worked on one real car, a 2013 Civic.
- Standard fault codes are explained for every make. Of the makers' own P1xxx codes, only Honda's are, from published code lists. Confirm them in the workshop manual before buying parts.
- The converter check is a hint and can't replace a workshop measurement.
- Coolant warnings start at 105 °C on a Honda and 115 °C on other makes, because some run hotter by design.
- Service intervals are starting points. Your service book has the right ones for your market.

Set everything up while parked. RiftDrive does not replace the car's own instruments.

## Your data

Everything is saved as JSON files in the app's own storage on your device, and nothing is sent anywhere. **Save backup** under Setup writes one car's records to a file, which you can add on another device. It leaves out the charts of each trip and your settings. That file contains the VIN if the car shares it. The connection log hides it.

A backup of the whole device to iCloud or Google can include these files. **Setup > Privacy and your data** has a button that deletes everything.

## If it doesn't connect

Go to **Setup** and tap **Save connection log**. It lists every message between the app and the adapter. Attach it if you open an issue.

## Working on the code

RiftDrive is a React and TypeScript app inside [Capacitor](https://capacitorjs.com).

| Command | What it does |
| --- | --- |
| `bun install` | Fetches the libraries |
| `bun run dev` | Runs the app in a browser at localhost:5178 |
| `bun test` | Tests the protocol, trips, servicing and warnings against simulated cars |
| `bun run apk` | Builds `release/riftdrive.apk` (needs zsh, JDK 21 and the Android SDK) |
| `bun run ios` | Builds the iPhone project and opens Xcode |
| `bun scripts/licences.mjs` | Lists the licences of the libraries in the app; every build runs it |
| `bun design/make-icons.tsx` | Redraws the app icons and the start-up picture from the logo (needs a Mac) |

`src/obd` talks to the car, `src/transport` holds the Bluetooth connections, `src/track` does cars, trips, servicing and warnings, and `src/ui` is the interface. `test/sim.ts` is the simulated car the tests use; it is not part of the app.

To keep your Apple team out of your commits, put `DEVELOPMENT_TEAM = XXXXXXXXXX` in `ios/signing.xcconfig` instead of choosing it in Xcode. Git ignores that file.

An APK you build is signed with your own computer's debug key, so Android won't install it over one from the Releases page. Save a backup of each car, uninstall the old app, install yours and add the backups again.

Fault code explanations for more makes are the most useful thing to add. They live in `src/obd/dtc-data.ts`; please say where each one comes from.

## Licence

[MIT](LICENSE). The font is [Mona Sans](https://github.com/github/mona-sans), under the SIL Open Font License.
