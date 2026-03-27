/**
 * Server entry point.
 *
 * Separated from app.ts so that tests can import the Express app
 * without starting a listener (Supertest creates its own ephemeral server).
 */
import app from "./app";

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
