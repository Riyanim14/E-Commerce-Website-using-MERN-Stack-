import axios from "axios";
const api = axios.create({ baseURL: import.meta.env.VITE_API || "http://localhost:4000/api" });
export default api;
