# Dark Motion Studio

Editor automático de vídeos com estética cinematográfica, construído com React, TypeScript, Vite e FFmpeg.wasm.

## Recursos desta versão

- Importação de múltiplas imagens (JPG, PNG, WEBP e outros formatos suportados pelo navegador).
- Prévia animada com movimento Ken Burns (zoom e deslocamento suave).
- Três tratamentos visuais: Noir Verde, Azul Noturno e Dourado.
- Duração por imagem, intensidade de movimento e formatos 9:16, 1:1 e 16:9.
- Renderização no navegador e tentativa de conversão para MP4 com FFmpeg.wasm.
- Fallback automático para WebM se a conversão MP4 falhar.
- Interface responsiva em português.

## Desenvolvimento local

Requer Node.js 20 ou superior.

```bash
npm install
npm run dev
```

Para gerar a versão de produção:

```bash
npm run build
npm run preview
```

## Publicação no GitHub Pages

O workflow em `.github/workflows/deploy.yml` compila e publica automaticamente quando há push na branch `main`.

No GitHub, abra **Settings → Pages** e confirme que a origem está configurada como **GitHub Actions**.

Depois da publicação, o endereço do projeto será:
https://londer419.github.io/dark-motion-studio/

## Observações técnicas

O processamento de vídeo acontece localmente no navegador. A primeira conversão MP4 baixa os componentes WebAssembly do FFmpeg, então pode demorar e consumir memória, especialmente em projetos longos ou com imagens muito grandes. Se o navegador não conseguir converter, o editor entrega o arquivo WebM gerado pela captura do canvas.

Nesta primeira versão, a trilha sonora aparece na interface como opção futura; ainda não é incorporada ao arquivo final. O editor trabalha com imagens estáticas e não substitui um pipeline de renderização em servidor para projetos pesados.
