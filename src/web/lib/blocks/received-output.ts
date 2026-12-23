export interface ReceivedOutput {
  data: string;
  end: number;
  cut: boolean;
}

export const nothingReceived: ReceivedOutput = { data: "", end: 0, cut: false };

export interface OutputChunk {
  offset: number;
  data: string;
}

export interface Received {
  output: ReceivedOutput;
  appended: string;
}

export function receiveChunk(output: ReceivedOutput, chunk: OutputChunk): Received {
  const chunkEnd = chunk.offset + chunk.data.length;
  if (chunkEnd <= output.end) return { output, appended: "" };
  const appended =
    chunk.offset > output.end ? chunk.data : chunk.data.slice(output.end - chunk.offset);
  return {
    output: {
      data: output.data + appended,
      end: chunkEnd,
      cut: output.cut || chunk.offset > output.end,
    },
    appended,
  };
}
