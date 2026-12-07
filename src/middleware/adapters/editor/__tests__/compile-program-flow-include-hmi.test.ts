import type { BoardInfo, PLCProjectData } from '../../../shared/ports/types'
import { compileProgramFlow, type CompileProgramIpcArgs, type CompileProgramTransport } from '../compile-program-flow'

const projectData: PLCProjectData = {
  dataTypes: [],
  pous: [
    {
      name: 'main',
      pouType: 'program',
      interface: { variables: [] },
      body: { language: 'st', value: '' },
      documentation: '',
    },
  ],
  configurations: {
    resource: {
      tasks: [{ name: 'task0', triggering: 'Cyclic', interval: 'T#20ms', priority: 1 }],
      instances: [{ name: 'instance0', program: 'main', task: 'task0' }],
      globalVariables: [],
    },
  },
}

const boards = new Map<string, BoardInfo>([
  ['Test Board', { core: 'esp32:esp32', compiler: 'arduino-cli', preview: '', specs: {} }],
])

async function sentArgs(includeHmi: boolean | undefined): Promise<CompileProgramIpcArgs | undefined> {
  let sent: CompileProgramIpcArgs | undefined
  const transport: CompileProgramTransport = {
    getAvailableBoards: async () => boards,
    loadBuildLibraries: async () => [],
    runCompileProgram: (args, onMessage) => {
      sent = args
      onMessage({ closePort: true, success: true })
    },
  }
  await compileProgramFlow(
    { projectData, boardTarget: 'Test Board', projectPath: '/tmp/project', includeHmi },
    transport,
    () => undefined,
  )
  return sent
}

describe('compileProgramFlow — includeHmi', () => {
  it('sends the choice to the main process', async () => {
    expect((await sentArgs(false))?.[11]).toBe(false)
    expect((await sentArgs(true))?.[11]).toBe(true)
  })

  it('sends null when the caller leaves it to the HMI Settings', async () => {
    expect((await sentArgs(undefined))?.[11]).toBeNull()
  })
})
