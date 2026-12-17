require("dotenv").config();

const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

const KIE_URL = "https://api.kie.ai/api/v1/jobs";

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

app.get("/", (req, res) => {
    res.sendFile(__dirname + "/public/index.html");
});

app.get("/api/health", (req, res) => {
    res.json({
        project: "Kingdom Sounds AI",
        status: "Running",
        apiKeyConfigured: Boolean(process.env.KIE_API_KEY)
    });
});

// CREATE MUSIC GENERATION TASK
app.post("/api/generate", async (req, res) => {
    try {
        const {
            prompt,
            lyrics = "",
            vocal = "Male Vocal",
            genre = "Contemporary Worship",
            mode = "song",
            durationSeconds = 60
        } = req.body;

        if (!process.env.KIE_API_KEY) {
            return res.status(500).json({
                error: "Kie.ai API key is not configured."
            });
        }

        if (
            typeof prompt !== "string" ||
            typeof lyrics !== "string" ||
            (!prompt.trim() && !lyrics.trim())
        ) {
            return res.status(400).json({
                error: "Please describe your song or provide lyrics."
            });
        }

        if (
            !Number.isInteger(durationSeconds) ||
            durationSeconds < 10 ||
            durationSeconds > 360
        ) {
            return res.status(400).json({
                error: "Duration must be between 10 and 360 seconds."
            });
        }

        const instrumental =
            mode === "instrumental" || vocal === "No Vocals";

        const customMode =
            !instrumental &&
            (mode === "lyrics" || Boolean(lyrics.trim()));

        const style = [
            genre,
            vocal === "Male and Female Duet" ? "Male and female duet" : "",
            vocal === "Choir" ? "Gospel choir vocals" : "",
            instrumental ? "Instrumental music only, no vocals" : ""
        ].filter(Boolean).join(", ");

        const input = {
            custom_mode: customMode,
            instrumental,
            model: "V6"
        };

        if (customMode) {
            input.title = (prompt.trim() || "Kingdom Sounds").slice(0, 80);
            input.style = style;
            input.lyrics = lyrics.trim();
            input.duration = durationSeconds;

            if (vocal === "Male Vocal") input.vocal_gender = "m";
            if (vocal === "Female Vocal") input.vocal_gender = "f";
        } else {
            input.style = style;
            input.prompt = [
                prompt.trim(),
                lyrics.trim() ? "Use these lyrics as reference: " + lyrics.trim() : ""
            ].filter(Boolean).join("\n").slice(0, 3000);
        }

        const response = await fetch(
            `${KIE_URL}/createTask`,
            {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${process.env.KIE_API_KEY}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    model: "ai-music-api/generate",
                    input
                })
            }
        );

        const result = await response.json();

        if (!response.ok || result.code !== 200 || !result.data?.taskId) {
            console.error("Kie.ai creation error:", result);
            return res.status(502).json({
                error: result.msg || "Kie.ai could not create the music task."
            });
        }

        res.json({
            taskId: result.data.taskId,
            status: "waiting"
        });

    } catch (error) {
        console.error("Generation error:", error);
        res.status(500).json({
            error: "Something went wrong while creating your music task."
        });
    }
});

// CHECK MUSIC GENERATION STATUS
app.get("/api/generate/:taskId", async (req, res) => {
    try {
        if (!process.env.KIE_API_KEY) {
            return res.status(500).json({
                error: "Kie.ai API key is not configured."
            });
        }

        const taskId = req.params.taskId;

        if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) {
            return res.status(400).json({
                error: "Invalid task ID."
            });
        }

        const response = await fetch(
            `${KIE_URL}/recordInfo?taskId=${encodeURIComponent(taskId)}`,
            {
                headers: {
                    "Authorization": `Bearer ${process.env.KIE_API_KEY}`
                }
            }
        );

        const result = await response.json();

        if (!response.ok || result.code !== 200) {
            return res.status(502).json({
                error: result.msg || "Could not check music generation status."
            });
        }

        const data = result.data || {};

        if (data.state === "success") {
            let resultData = {};

            try {
                resultData = typeof data.resultJson === "string"
                    ? JSON.parse(data.resultJson)
                    : (data.resultJson || {});
            } catch (error) {
                console.error("Could not parse result:", error);
            }

            const audioUrl =
                resultData.data?.[0]?.audio_url ||
                resultData.resultUrls?.[0] ||
                resultData.audio_url;

            if (!audioUrl) {
                return res.json({
                    status: "fail",
                    error: "Generation finished, but no audio link was returned."
                });
            }

            return res.json({
                status: "success",
                audioUrl
            });
        }

        if (data.state === "fail") {
            return res.json({
                status: "fail",
                error: data.failMsg || "Music generation failed."
            });
        }

        res.json({
            status: data.state || "generating"
        });

    } catch (error) {
        console.error("Status check error:", error);
        res.status(500).json({
            error: "Could not check generation progress."
        });
    }
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Kingdom Sounds AI running on port ${PORT}`);
    });
}

module.exports = app;
