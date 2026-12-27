# Haal-Chaal (हाल-चाल)

**An AI that phones your grandparent in their language, then gives you a reason to call them back.**

Built for the Sarvam Year-End Hackathon, track: Call Family More.

Most of us mean to call home more. We don't, because we're busy and we run out of things to say after "how are you?". Haal-Chaal has a short, friendly chat with your grandparent and sends you a letter: something they said, in their own words, and one specific thing to ask when you call. Each real call you make earns a stamp.

It's meant to lead to more family calls, not replace them.

## Try it

**Live: https://haal-chaal-13pc.onrender.com** (after a quiet spell, the first visit takes about a minute to load)

You need [Node.js](https://nodejs.org) 20.12 or newer.

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm start
```

Open http://localhost:3000. Without an API key you'll see a sample family. To talk to it live, create a key at [Indus](https://indus.sarvam.ai/key-management), put it in `.env` as `SARVAM_API_KEY`, and restart.

## How it uses Sarvam

| Product | What it does here | Code |
| --- | --- | --- |
| **Saaras v4** | Hears the grandparent in the browser check-in | `listen` in `lib/sarvam.js` |
| **Sarvam 105B** | Holds the conversation and writes the letter | `converse`, `writeJson` |
| **Bulbul v4 Flash** | Speaks, a little slower than normal | `speak` |
| **Sarvam 105B**, again | Translates each line and the quote. It is told who is who, so Asha stays Asha and doesn't become "hope" | `translate` |
| **Mayura** | Backup translator if 105B is unavailable | `translate` |
| **Sarvam Prism** | Decides if they need help now, or would love a call today | `decide` |
| **Voice Agents** | Places the real phone call | `lib/phone.js`, `agent/voice-agent.md` |

Languages: Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu and English.

## How it stays honest

- **It always says it's an AI**, who asked it to call, and that the family will hear back. This greeting is fixed text in each language, not written by the model.
- **It never invents a quote.** If the model's quote isn't in the transcript, the app uses the person's real words instead.
- **It doesn't give medical or money advice**, and never asks for an OTP, PIN or bank details.
- **It stores little.** Browser check-ins are processed by Sarvam and saved only in your browser. For phone calls, the server keeps the last 50 results, which need the family passcode to read.

## Real phone calls

1. Rent a number: Sarvam Voice Agents > Deploy > Phone Numbers > Add Connection > Rent from Sarvam. This needs ID verification.
2. Create the agent by following [agent/voice-agent.md](agent/voice-agent.md).
3. Fill in the second section of `.env`. `PUBLIC_URL` must be a public https address, because Sarvam sends the result of each call there.

The live link is public, so the app only phones numbers in `ALLOWED_NUMBERS`, and only after someone enters the family passcode. Get permission from the person before adding their number.

## Checks

```bash
npm test
```

```bash
npm run typecheck
```
