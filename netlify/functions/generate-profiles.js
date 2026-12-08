// 3. Call Gemini API with 3.x model fallback
    const modelTiers = [
      "gemini-3.5-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "gemini-3.1-flash-lite",
    ];

    let geminiText = null;
    let modelUsed = null;
    const errorsByModel = [];

    for (const model of modelTiers) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 512 },
          },
        }),
      });

      const data = await res.json();
      if (res.ok && data.candidates?.[0]?.content?.parts?.[0]?.text) {
        geminiText = data.candidates[0].content.parts[0].text;
        modelUsed = model;
        break;
      }

      const errMsg = data.error?.message || `HTTP ${res.status}`;
      console.warn(`[generate-profiles] ${model} failed (${res.status}): ${errMsg}`);
      errorsByModel.push(`${model}: ${errMsg}`);
    }

    if (!geminiText) {
      return {
        statusCode: 502,
        body: JSON.stringify({
          error: "Gemini API failed",
          details: errorsByModel.join(" | "),
        }),
      };
    }