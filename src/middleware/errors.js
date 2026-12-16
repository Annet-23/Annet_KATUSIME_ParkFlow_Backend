import { ZodError } from "zod";

export function notFound(req, res) {
    res.status(404).json({ error: "The requested endpoint was not found." });
}

export function errorHandler(error, req, res, next) {
    if (error instanceof ZodError) {
        return res.status(400).json({ error: "Please check the submitted information.", details: error.issues.map(issue => ({ field: issue.path.join("."), message: issue.message })) });
    }
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "That record already exists." });
    if (error.code === "ER_NO_REFERENCED_ROW_2") return res.status(400).json({ error: "A linked record does not exist." });
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: "An unexpected server error occurred." });
}
