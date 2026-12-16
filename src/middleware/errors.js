import { ZodError } from "zod";

export function notFound(req, res) {
    res.status(404).json({ error: "The requested endpoint was not found." });
}

export function errorHandler(error, req, res, next) {
    if (error instanceof ZodError) {
        return res.status(400).json({ error: "Please check the submitted information.", details: error.issues.map(issue => ({ field: issue.path.join("."), message: issue.message })) });
    }
    if (error.code === 11000) return res.status(409).json({ error: "That record already exists or a vehicle or slot is already active." });
    if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ error: "The submitted data is invalid." });
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: "An unexpected server error occurred." });
}

