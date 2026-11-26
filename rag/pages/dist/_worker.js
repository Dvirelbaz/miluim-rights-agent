// Pages "advanced mode": every request goes to the miluim-rag Worker (service binding RAG).
export default {
  fetch(request, env) {
    return env.RAG.fetch(request);
  },
};
