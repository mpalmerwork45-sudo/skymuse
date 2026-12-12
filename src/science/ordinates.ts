/**
 * Plane-parallel discrete ordinates for the diffuse illumination of a point.
 * Direct surface light and the camera's single scatter still follow spherical
 * paths. A layer's diffuse source is constant, its extinction is exponential,
 * and internal and surface reflections are summed by a boundary recursion.
 */
import { lowerIndex } from './sampling';

// Eight-point Gauss–Legendre on each half range. Positive mu looks towards
// the sky and therefore measures downward flux. Weights integrate d(mu).
const MU = [0.01985507175123191, 0.1016667612931866, 0.2372337950418355, 0.4082826787521751, 0.5917173212478248, 0.7627662049581645, 0.8983332387068134, 0.9801449282487681];
const WEIGHT = [0.05061426814518853, 0.1111905172266872, 0.1568533229389434, 0.1813418916891808, 0.1813418916891808, 0.1568533229389434, 0.1111905172266872, 0.05061426814518853];
export { MU as HALF_MU, WEIGHT as HALF_WEIGHTS };
const HALF = MU.length, N = 2*HALF, RHS = HALF+1;
const DIRECTIONS = MU.concat(MU.map(x=>-x));
const W = WEIGHT.concat(WEIGHT);
const TWO_PI = 2*Math.PI;
const ANGLES = 128;

// Rayleigh needs three modes. The successive HG moments decay like g^m.
// The camera's diffuse term has at least two scatters. Use this decay to
// choose a truncation, retaining up to 16 modes in narrow particle lobes.
export function azimuthOrders(depth:number, g:number) {
  if(depth<=0||Math.abs(g)<.01)return 3;
  const tolerance=.006/Math.min(1,Math.sqrt(depth));
  return Math.max(3,Math.min(16,Math.ceil(Math.log(tolerance)/(2*Math.log(Math.abs(g))))));
}

export interface OpticalLayer {
  tau:number;
  rayleigh:number;
  aerosol:number;
  cloud:number;
  beam:number;
  mu:number;
  thermal:number;
}

interface Kernel {
  // Fourier coefficients of p per steradian. The same kernel is used to
  // project the direct source onto the streams and the streams onto the view.
  matrix:Float64Array;
  angular:Float64Array;
}

function phaseRow(row:Float64Array,mu:number,g:number|null,orders:number) {
  row.fill(0);
  for(let i=0;i<N;i++) {
    const a=mu*DIRECTIONS[i], b=Math.sqrt((1-mu*mu)*(1-DIRECTIONS[i]**2));
    if(g===null) {
      const k=3/(16*Math.PI);
      row[i]=k*(1+a*a+.5*b*b);
      if(orders>1)row[N+i]=k*a*b;
      if(orders>2)row[2*N+i]=k*b*b/4;
    } else {
      // Midpoint cosine quadrature on [0,pi] for the even HG kernel.
      const n=64;
      for(let j=0;j<n;j++) {
        const cos=Math.cos((j+.5)*Math.PI/n);
        const d=1+g*g-2*g*(a+b*cos);
        const p=(1-g*g)/(4*Math.PI*n*d*Math.sqrt(d));
        let c0=1,c1=cos;
        for(let m=0;m<orders;m++) {
          row[m*N+i]+=c0*p;
          const c2=2*cos*c1-c0;
          c0=c1;c1=c2;
        }
      }
    }
  }
}

const kernels=new Map<string,Kernel>();
function kernel(g:number|null,orders:number): Kernel {
  const key=g+'|'+orders;
  const saved=kernels.get(key);
  if(saved)return saved;
  const row=new Float64Array(orders*N),matrix=new Float64Array(orders*N*N);
  for(let j=0;j<N;j++) {
    phaseRow(row,DIRECTIONS[j],g,orders);
    for(let m=0;m<orders;m++) for(let i=0;i<N;i++)
      matrix[(m*N+j)*N+i]=row[m*N+i]*W[i]*TWO_PI;
  }
  // Symmetric diagonal balancing preserves reciprocity AND unit integrated
  // scattering when the forward lobe is narrower than the ordinate spacing.
  const scale=new Float64Array(N).fill(1),norm=new Float64Array(N);
  for(let step=0;step<28;step++) {
    for(let j=0;j<N;j++) {
      let sum=0;
      for(let i=0;i<N;i++)sum+=matrix[j*N+i]*scale[i];
      norm[j]=sum*scale[j];
    }
    for(let i=0;i<N;i++)scale[i]/=Math.sqrt(norm[i]);
  }
  for(let m=0;m<orders;m++) for(let j=0;j<N;j++) for(let i=0;i<N;i++)
    matrix[(m*N+j)*N+i]*=scale[j]*scale[i];
  const angular=new Float64Array((ANGLES+1)*orders*N);
  for(let j=0;j<=ANGLES;j++) {
    phaseRow(row,Math.cos(Math.PI*j/ANGLES),g,orders);
    let sum=0;
    for(let i=0;i<N;i++)sum+=row[i]*scale[i]*W[i]*TWO_PI;
    for(let m=0;m<orders;m++) for(let i=0;i<N;i++)
      angular[(j*orders+m)*N+i]=row[m*N+i]*scale[i]/sum;
  }
  if(kernels.size>=128)kernels.delete(kernels.keys().next().value!);
  const answer={matrix,angular};
  kernels.set(key,answer);
  return answer;
}

// Solve n by n with a block of n/2+1 right-hand sides. The matrix is a
// nonsingular M-matrix for a passive finite layer with an open upper side.
function solve(a:Float64Array,b:Float64Array,base:number) {
  for(let k=0;k<N;k++) {
    const pivot=1/a[k*N+k];
    for(let j=k+1;j<N;j++)a[k*N+j]*=pivot;
    for(let j=0;j<RHS;j++)b[base+k*RHS+j]*=pivot;
    for(let i=k+1;i<N;i++) {
      const factor=a[i*N+k];
      for(let j=k+1;j<N;j++)a[i*N+j]-=factor*a[k*N+j];
      for(let j=0;j<RHS;j++)b[base+i*RHS+j]-=factor*b[base+k*RHS+j];
    }
  }
  for(let k=N-1;k>0;k--) for(let i=0;i<k;i++) {
    const factor=a[i*N+k];
    for(let j=0;j<RHS;j++)b[base+i*RHS+j]-=factor*b[base+k*RHS+j];
  }
}

export interface DiffuseField {
  orders:number;
  height:number[];
  intensity:Float64Array;
  flux:number;
  molecular:Kernel;
  particles:Kernel;
  cloud:Kernel;
  isotropic:number;
}

/** Solve one band. For each azimuthal cosine mode, build the upward response
 * of the stack below each interface. Then propagate the top boundary down. */
export function solveOrdinates(layers:OpticalLayer[],height:number[],albedo:number,groundFlux:number,
                               isotropic:number,gAerosol:number,gCloud:number,orders:number,topRadiance=0):DiffuseField {
  const molecular=kernel(null,orders),particles=kernel(gAerosol,orders),cloud=kernel(gCloud,orders);
  const count=layers.length;
  const intensity=new Float64Array(count*N*orders);
  const t=new Float64Array(HALF),f=new Float64Array(HALF),h=new Float64Array(HALF);
  const source=new Float64Array(N),scatter=new Float64Array(N*N);
  const matrix=new Float64Array(N*N),emission=new Float64Array(N*RHS);
  const mean=new Float64Array(count*N*RHS),down=new Float64Array(count*HALF*RHS);
  const r=new Float64Array(HALF*RHS),next=new Float64Array(HALF*RHS);
  let flux=0;
  for(let m=0;m<orders;m++) {
    // Last column holds the additive term (direct and thermal source).
    r.fill(0);
    if(m===0)for(let i=0;i<HALF;i++) {
      for(let j=0;j<HALF;j++)r[i*RHS+j]=2*albedo*MU[j]*W[j];
      r[i*RHS+HALF]=groundFlux/Math.PI;
    }
    for(let z=0;z<count;z++) {
      const {tau,rayleigh,aerosol,cloud:cloudDepth,beam,mu,thermal}=layers[z];
      const a=z*N*RHS, b=z*HALF*RHS;
      const normal=tau>0?1/tau:0;
      const dipole=rayleigh*normal*(1-isotropic),iso=m===0?rayleigh*normal*isotropic:0;
      const dust=aerosol*normal, condensate=cloudDepth*normal;
      const x=Math.acos(Math.min(1,Math.max(-1,mu)))*ANGLES/Math.PI;
      const row=Math.min(ANGLES-1,Math.floor(x)),u=x-row;
      const start=(row*orders+m)*N;
      for(let i=0;i<HALF;i++) {
        const q=tau/MU[i];
        t[i]=Math.exp(-q);
        f[i]=q>1e-7?-Math.expm1(-q)/q:1-.5*q;
        h[i]=1-f[i];
      }
      for(let i=0;i<N;i++) {
        const lo=start+i, hi=lo+orders*N;
        source[i]=beam*(dipole*((1-u)*molecular.angular[lo]+u*molecular.angular[hi])
          +iso/(4*Math.PI)+dust*((1-u)*particles.angular[lo]+u*particles.angular[hi])
          +condensate*((1-u)*cloud.angular[lo]+u*cloud.angular[hi]))+(m===0?thermal:0);
        for(let j=0;j<N;j++) {
          const index=(m*N+i)*N+j;
          scatter[i*N+j]=dipole*molecular.matrix[index]+iso*.5*W[j]
            +dust*particles.matrix[index]+condensate*cloud.matrix[index];
        }
      }
      // The cell mean I = F I_in + (1-F) S where S = source + scatter I.
      // Upward input is R times the downward output plus stack emission.
      // Express the resulting mean as an affine map of the incident sky.
      for(let i=0;i<HALF;i++) {
        const other=i+HALF;
        for(let j=0;j<N;j++) {
          let reflected=0;
          for(let k=0;k<HALF;k++)reflected+=r[i*RHS+k]*(1-t[k])*scatter[k*N+j];
          matrix[i*N+j]=(i===j?1:0)-h[i]*scatter[i*N+j];
          matrix[other*N+j]=(other===j?1:0)-h[i]*scatter[other*N+j]-f[i]*reflected;
        }
        let incident=r[i*RHS+HALF];
        for(let j=0;j<HALF;j++) {
          incident+=r[i*RHS+j]*(1-t[j])*source[j];
          mean[a+i*RHS+j]=i===j?f[i]:0;
          mean[a+other*RHS+j]=f[i]*r[i*RHS+j]*t[j];
        }
        mean[a+i*RHS+HALF]=h[i]*source[i];
        mean[a+other*RHS+HALF]=h[i]*source[other]+f[i]*incident;
      }
      solve(matrix,mean,a);
      for(let i=0;i<N;i++)for(let j=0;j<RHS;j++) {
        let sum=j===HALF?source[i]:0;
        for(let k=0;k<N;k++)sum+=scatter[i*N+k]*mean[a+k*RHS+j];
        emission[i*RHS+j]=sum;
        if(i<HALF)down[b+i*RHS+j]=(i===j?t[i]:0)+(1-t[i])*sum;
      }
      for(let i=0;i<HALF;i++)for(let j=0;j<RHS;j++) {
        let incoming=j===HALF?r[i*RHS+HALF]:0;
        for(let k=0;k<HALF;k++)incoming+=r[i*RHS+k]*down[b+k*RHS+j];
        next[i*RHS+j]=t[i]*incoming+(1-t[i])*emission[(i+HALF)*RHS+j];
      }
      r.set(next);
    }
    const top=new Float64Array(RHS),bottom=new Float64Array(RHS);
    if(m===0)top.fill(topRadiance,0,HALF);
    top[HALF]=bottom[HALF]=1;
    for(let z=count-1;z>=0;z--) {
      for(let i=0;i<N;i++) {
        let v=0,d=0;
        for(let j=0;j<RHS;j++) {
          v+=mean[(z*N+i)*RHS+j]*top[j];
          if(i<HALF)d+=down[(z*HALF+i)*RHS+j]*top[j];
        }
        intensity[(z*orders+m)*N+i]=v;
        if(i<HALF)bottom[i]=d;
      }
      top.set(bottom);
    }
    if(m===0)for(let j=0;j<HALF;j++)flux+=TWO_PI*W[j]*MU[j]*top[j];
  }
  return {orders,height,intensity,flux,molecular,particles,cloud,isotropic};
}

export function addDiffuse(field:DiffuseField,height:number,mu:number,tr:number,ta:number,tc:number,
                           factor:number,output:Float64Array,offset:number) {
  const {orders,intensity,molecular,particles,cloud,isotropic}=field;
  const x=Math.acos(Math.min(1,Math.max(-1,mu)))*ANGLES/Math.PI;
  const row=Math.min(ANGLES-1,Math.floor(x)),u=x-row;
  const z=lowerIndex(field.height,height);
  const v=Math.min(1,Math.max(0,(height-field.height[z])/(field.height[z+1]-field.height[z])));
  const stride=orders*N;
  for(let m=0;m<orders;m++) {
    let sum=0;
    for(let j=0;j<N;j++) {
      const a=(row*orders+m)*N+j,b=a+stride,lo=(z*orders+m)*N+j;
      const rayleigh=(1-u)*molecular.angular[a]+u*molecular.angular[b];
      const phase=tr*((1-isotropic)*rayleigh+(m===0?isotropic/(4*Math.PI):0))
        +ta*((1-u)*particles.angular[a]+u*particles.angular[b])
        +tc*((1-u)*cloud.angular[a]+u*cloud.angular[b]);
      sum+=phase*W[j]*((1-v)*intensity[lo]+v*intensity[lo+stride]);
    }
    output[offset+m]+=TWO_PI*factor*sum*(m===0?1:2);
  }
}
